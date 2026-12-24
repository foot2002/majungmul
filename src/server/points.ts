import type { TransactionSql } from "postgres";
import type { getDb } from "./db";
import { grantCovers } from "./grant-dates";
import { periodStart, type Period } from "./post-quota";

type Sql = ReturnType<typeof getDb> | TransactionSql;

export const SHORTS_POINT_COST = 1;
const LEGACY_SHORT_POINTS = 100;
const SHORTS_EMPTY = "남은 쇼츠가 없어요. 요금제 쇼츠와 충전한 쇼츠는 그 달이 끝나면 사라지고, 다음 달에 새로 시작해요.";
const TRIAL_CYCLE_AT = new Date("2020-01-01T00:00:00.000Z");

/** Older rows stored 100 points per short. Counts stay as they are. */
export function shortCount(raw: number) {
  const value = Math.max(0, Math.floor(Number(raw) || 0));
  return value >= LEGACY_SHORT_POINTS ? Math.floor(value / LEGACY_SHORT_POINTS) : value;
}

function shortScale(raw: number) {
  const value = Math.max(0, Math.floor(Number(raw) || 0));
  return value >= LEGACY_SHORT_POINTS ? LEGACY_SHORT_POINTS : 1;
}

export type PointGrantView = {
  id: string;
  serviceName: string;
  code: string;
  status: string;
  period: Period;
  pointAmount: number;
  charged: number;
  spent: number;
  remaining: number;
  periodStart: string;
  scale: number;
};

// Schema is provisioned separately via deploy/rds/schema.sql and billing.sql.
// Runtime point operations must work with the application's data-only DB role.

function asPeriod(value: unknown): Period {
  return value === "week" || value === "month" || value === "year" ? value : "day";
}

export function planPointSpend(
  cycles: { id: string; remaining: number; periodStart: string }[],
  topups: { id: string; remaining: number; createdAt: number }[],
  cost: number,
) {
  const available =
    cycles.reduce((sum, cycle) => sum + cycle.remaining, 0) +
    topups.reduce((sum, topup) => sum + topup.remaining, 0);
  if (available < cost) return null;
  let left = cost;
  const cycleTakes: { id: string; periodStart: string; take: number }[] = [];
  for (const cycle of cycles) {
    if (left <= 0) break;
    const take = Math.min(cycle.remaining, left);
    if (take <= 0) continue;
    cycleTakes.push({ id: cycle.id, periodStart: cycle.periodStart, take });
    left -= take;
  }
  const topupTakes: { id: string; take: number }[] = [];
  for (const topup of [...topups].sort((a, b) => a.createdAt - b.createdAt)) {
    if (left <= 0) break;
    const take = Math.min(topup.remaining, left);
    if (take <= 0) continue;
    topupTakes.push({ id: topup.id, take });
    left -= take;
  }
  return left === 0 ? { cycleTakes, topupTakes } : null;
}

async function openCycle(
  db: Sql,
  userId: string,
  grantId: string,
  period: Period,
  pointAmount: number,
  now: Date,
  write = true,
) {
  const start = periodStart(period, now);
  if (write) {
    await db`
      insert into member_point_cycles (user_id, service_grant_id, period_start, charged, spent)
      values (${userId}::uuid, ${grantId}::uuid, ${start}, ${pointAmount}, 0)
      on conflict (service_grant_id, period_start) do nothing
    `;
  }
  const rows = await db`
    select charged, spent
    from member_point_cycles
    where service_grant_id = ${grantId}::uuid and period_start = ${start}
    limit 1
  `;
  const chargedRaw = Number(rows[0]?.["charged"] ?? (write ? 0 : pointAmount));
  const spentRaw = Number(rows[0]?.["spent"] || 0);
  const scale = shortScale(Math.max(chargedRaw, spentRaw));
  const charged = Math.floor(chargedRaw / scale);
  const spent = Math.floor(spentRaw / scale);
  return { start, charged, spent, remaining: Math.max(0, charged - spent), scale };
}

export async function readPointBalance(db: Sql, userId: string, now = new Date(), writeCycle = true) {
  const grants = await db`
    select g.id, g.status, g.period, g.point_period, g.point_amount, g.starts_at, g.ends_at, s.name, s.code, s.status as service_status
    from member_service_grants g
    join services s on s.id = g.service_id
    where g.user_id = ${userId}::uuid
    order by g.granted_at
  `;
  const views: PointGrantView[] = [];
  for (const row of grants) {
    const code = row["code"] ? String(row["code"]) : "";
    if (code === "topup") continue;
    const period = asPeriod(row["point_period"] || row["period"]);
    const pointAmountRaw = Number(row["point_amount"] || 0);
    const startsAt = row["starts_at"] ? new Date(row["starts_at"] as string | Date) : null;
    const endsAt = row["ends_at"] ? new Date(row["ends_at"] as string | Date) : null;
    const serviceOpen = row["service_status"] == null || String(row["service_status"]) === "active";
    const active = String(row["status"]) === "active" && serviceOpen && grantCovers(startsAt, endsAt, now);
    const lifetime = code === "trial";
    const cycle = active
      ? await openCycle(db, userId, String(row["id"]), lifetime ? "year" : period, pointAmountRaw, lifetime ? TRIAL_CYCLE_AT : now, writeCycle)
      : { start: periodStart(lifetime ? "year" : period, lifetime ? TRIAL_CYCLE_AT : now), charged: 0, spent: 0, remaining: 0, scale: 1 };
    views.push({
      id: String(row["id"]),
      serviceName: String(row["name"] || "서비스"),
      code,
      status: String(row["status"]),
      period,
      pointAmount: shortCount(pointAmountRaw),
      charged: cycle.charged,
      spent: cycle.spent,
      remaining: cycle.remaining,
      periodStart: cycle.start.toISOString(),
      scale: cycle.scale,
    });
  }
  let topups: { id: string; remaining: number; createdAt: string; scale: number }[] = [];
  try {
    const rows = await db`
      select id, remaining, created_at
      from member_point_topups
      where user_id = ${userId}::uuid and remaining > 0
      order by created_at
    `;
    const monthStart = periodStart("month", now).getTime();
    topups = rows.map((row) => {
      const raw = Number(row["remaining"] || 0);
      const scale = shortScale(raw);
      return {
        id: String(row["id"]),
        remaining: Math.floor(raw / scale),
        createdAt: new Date(row["created_at"] as string | Date).toISOString(),
        scale,
      };
    }).filter((item) => new Date(item.createdAt).getTime() >= monthStart);
  } catch {
    topups = [];
  }
  const paidLive = views.some((item) => item.status === "active" && (item.code === "basic" || item.code === "pro"));
  if (paidLive) {
    for (const view of views) {
      if (view.code === "trial") view.remaining = 0;
    }
  }
  const topupRemaining = topups.reduce((sum, item) => sum + item.remaining, 0);
  const balance =
    views
      .filter((item) => item.status === "active")
      .reduce((sum, item) => sum + item.remaining, 0) + topupRemaining;
  return {
    balance,
    cost: SHORTS_POINT_COST,
    after: Math.max(0, balance - SHORTS_POINT_COST),
    grants: views,
    topups,
    topupRemaining,
  };
}

export async function spendPoints(
  db: Sql,
  userId: string,
  cost = SHORTS_POINT_COST,
  now = new Date(),
) {
  const run = async (tx: Sql) => {
    // Serialize all spends for this member, including completion retries in other tabs.
    await tx`select id from users where id = ${userId}::uuid for update`;
    const current = await readPointBalance(tx, userId, now);
    if (current.balance < cost) {
      return {
        ok: false as const,
        error: SHORTS_EMPTY,
        points: current,
      };
    }
    const plan = planPointSpend(
      current.grants
        .filter((grant) => grant.status === "active" && grant.remaining > 0)
        .map((grant) => ({
          id: grant.id,
          remaining: grant.remaining,
          periodStart: grant.periodStart,
        })),
      (current.topups || []).map((topup) => ({
        id: topup.id,
        remaining: topup.remaining,
        createdAt: new Date(topup.createdAt).getTime(),
      })),
      cost,
    );
    if (!plan) {
      return {
        ok: false as const,
        error: SHORTS_EMPTY,
        points: current,
      };
    }
    for (const take of plan.cycleTakes) {
      const scale = current.grants.find((grant) => grant.id === take.id)?.scale || 1;
      const units = take.take * scale;
      await tx`
        update member_point_cycles
        set spent = spent + ${units}, updated_at = now()
        where service_grant_id = ${take.id}::uuid
          and period_start = ${take.periodStart}::timestamptz
          and charged - spent >= ${units}
      `;
    }
    for (const take of plan.topupTakes) {
      const scale = current.topups?.find((topup) => topup.id === take.id)?.scale || 1;
      const units = take.take * scale;
      await tx`
        update member_point_topups
        set remaining = remaining - ${units}
        where id = ${take.id}::uuid and remaining >= ${units}
      `;
    }
    if (plan.cycleTakes.length + plan.topupTakes.length === 0 && cost > 0) {
      return {
        ok: false as const,
        error: SHORTS_EMPTY,
        points: await readPointBalance(tx, userId, now),
      };
    }
    return { ok: true as const, points: await readPointBalance(tx, userId, now) };
  };
  if ("begin" in db && typeof db.begin === "function") {
    // Use a shared begin signature for pooled and transactional connections.
    const transaction: Pick<TransactionSql, "begin"> = db;
    return transaction.begin(run);
  }
  return run(db);
}

export async function refundPoints(
  db: Sql,
  userId: string,
  cost = SHORTS_POINT_COST,
  now = new Date(),
) {
  const current = await readPointBalance(db, userId, now);
  let left = cost;
  for (const grant of current.grants) {
    if (left <= 0 || grant.spent <= 0) continue;
    const units = Math.min(grant.spent, left) * (grant.scale || 1);
    const give = Math.min(grant.spent, left);
    await db`
      update member_point_cycles
      set spent = greatest(spent - ${units}, 0), updated_at = now()
      where service_grant_id = ${grant.id}::uuid
        and period_start = ${grant.periodStart}::timestamptz
        and spent >= ${units}
    `;
    left -= give;
  }
  return { ok: left === 0, points: await readPointBalance(db, userId, now) };
}

export async function topUpPoints(
  db: Sql,
  userId: string,
  grantId: string,
  amount: number,
  now = new Date(),
) {
  if (!Number.isInteger(amount) || amount < 1 || amount > 1000000) {
    return { error: "추가 충전 포인트는 1부터 1000000까지예요" };
  }
  const rows = await db`
    select id, status, period, point_amount
    from member_service_grants
    where id = ${grantId}::uuid and user_id = ${userId}::uuid
    limit 1
  `;
  const grant = rows[0];
  if (!grant) return { error: "서비스 권한을 찾지 못했어요" };
  if (String(grant["status"]) !== "active")
    return { error: "사용 중인 서비스에만 충전할 수 있어요" };
  const period = asPeriod(grant["period"]);
  await openCycle(db, userId, grantId, period, Number(grant["point_amount"] || 0), now);
  const start = periodStart(period, now);
  await db`
    update member_point_cycles
    set charged = charged + ${amount}, updated_at = now()
    where service_grant_id = ${grantId}::uuid and period_start = ${start}
  `;
  return { points: await readPointBalance(db, userId, now) };
}

export function parsePointAmount(value: unknown) {
  const amount = Number(value);
  if (!Number.isInteger(amount) || amount < 0 || amount > 1000000) return null;
  return amount;
}
