import type { TransactionSql } from "postgres";
import type { getDb } from "./db";
import { periodStart, type Period } from "./post-quota";

type Sql = ReturnType<typeof getDb> | TransactionSql;

export const SHORTS_POINT_COST = 100;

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
};

let schemaReady: Promise<void> | null = null;

export function clearPointSchemaCache() {
  schemaReady = null;
}

async function hasColumn(db: Sql, table: string, column: string) {
  const rows = await db`
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = ${table} and column_name = ${column}
  `;
  return rows.length > 0;
}

async function hasTable(db: Sql, table: string) {
  const rows = await db`
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = ${table}
  `;
  return rows.length > 0;
}

export function ensurePointSchema(db: Sql) {
  if (!schemaReady) {
    schemaReady = (async () => {
      // The application role can read and write rows, but it does not own the tables.
      // Skip DDL when deploy/rds/billing.sql is already applied.
      const ready = (
        await Promise.all([
          hasColumn(db, "services", "point_amount"),
          hasColumn(db, "services", "code"),
          hasColumn(db, "services", "point_period"),
          hasColumn(db, "member_service_grants", "point_amount"),
          hasColumn(db, "member_service_grants", "point_period"),
          hasTable(db, "member_point_cycles"),
          hasTable(db, "member_point_topups"),
        ])
      ).every(Boolean);
      if (ready) return;
      const serviceColumn = await hasColumn(db, "services", "point_amount");
      const grantColumn = await hasColumn(db, "member_service_grants", "point_amount");
      if (!serviceColumn) await db`alter table services add column if not exists point_amount integer not null default 0`;
      if (!grantColumn) await db`alter table member_service_grants add column if not exists point_amount integer not null default 0`;
      if (!serviceColumn) {
        await db`
          update services
          set point_amount = create_limit * ${SHORTS_POINT_COST}
          where point_amount = 0 and create_limit > 0
        `;
      }
      if (!grantColumn) {
        await db`
          update member_service_grants
          set point_amount = create_limit * ${SHORTS_POINT_COST}
          where point_amount = 0 and create_limit > 0
        `;
      }
      if (!(await hasTable(db, "member_point_cycles"))) {
        await db`
          create table if not exists member_point_cycles (
            id uuid primary key default gen_random_uuid(),
            user_id uuid not null references users(id) on delete cascade,
            service_grant_id uuid not null references member_service_grants(id) on delete cascade,
            period_start timestamptz not null,
            charged integer not null default 0 check (charged >= 0),
            spent integer not null default 0 check (spent >= 0),
            updated_at timestamptz not null default now(),
            unique (service_grant_id, period_start)
          )
        `;
        await db`create index if not exists member_point_cycles_user_idx on member_point_cycles (user_id)`;
      }
      if (!(await hasColumn(db, "services", "code"))) await db`alter table services add column if not exists code text`;
      if (!(await hasColumn(db, "services", "point_period"))) await db`alter table services add column if not exists point_period text`;
      if (!(await hasColumn(db, "member_service_grants", "point_period"))) {
        await db`alter table member_service_grants add column if not exists point_period text`;
      }
      if (!(await hasTable(db, "member_point_topups"))) {
        await db`
          create table if not exists member_point_topups (
            id uuid primary key default gen_random_uuid(),
            user_id uuid not null references users(id) on delete cascade,
            payment_id uuid not null unique references payments(id) on delete cascade,
            points integer not null check (points > 0),
            remaining integer not null check (remaining >= 0),
            created_at timestamptz not null default now()
          )
        `;
      }
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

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
) {
  const start = periodStart(period, now);
  await db`
    insert into member_point_cycles (user_id, service_grant_id, period_start, charged, spent)
    values (${userId}::uuid, ${grantId}::uuid, ${start}, ${pointAmount}, 0)
    on conflict (service_grant_id, period_start) do nothing
  `;
  const rows = await db`
    select charged, spent
    from member_point_cycles
    where service_grant_id = ${grantId}::uuid and period_start = ${start}
    limit 1
  `;
  const charged = Number(rows[0]?.["charged"] || 0);
  const spent = Number(rows[0]?.["spent"] || 0);
  return { start, charged, spent, remaining: Math.max(0, charged - spent) };
}

export async function readPointBalance(db: Sql, userId: string, now = new Date()) {
  await ensurePointSchema(db);
  const grants = await db`
    select g.id, g.status, g.period, g.point_period, g.point_amount, s.name, s.code
    from member_service_grants g
    join services s on s.id = g.service_id
    where g.user_id = ${userId}::uuid
    order by g.granted_at
  `;
  const views: PointGrantView[] = [];
  for (const row of grants) {
    const period = asPeriod(row["point_period"] || row["period"]);
    const pointAmount = Number(row["point_amount"] || 0);
    const active = String(row["status"]) === "active";
    const cycle = active
      ? await openCycle(db, userId, String(row["id"]), period, pointAmount, now)
      : { start: periodStart(period, now), charged: 0, spent: 0, remaining: 0 };
    views.push({
      id: String(row["id"]),
      serviceName: String(row["name"] || "서비스"),
      code: row["code"] ? String(row["code"]) : "",
      status: String(row["status"]),
      period,
      pointAmount,
      charged: cycle.charged,
      spent: cycle.spent,
      remaining: cycle.remaining,
      periodStart: cycle.start.toISOString(),
    });
  }
  let topups: { id: string; remaining: number; createdAt: string }[] = [];
  try {
    const rows = await db`
      select id, remaining, created_at
      from member_point_topups
      where user_id = ${userId}::uuid and remaining > 0
      order by created_at
    `;
    topups = rows.map((row) => ({
      id: String(row["id"]),
      remaining: Number(row["remaining"] || 0),
      createdAt: new Date(row["created_at"] as string | Date).toISOString(),
    }));
  } catch {
    topups = [];
  }
  const topupRemaining = topups.reduce((sum, item) => sum + item.remaining, 0);
  const balance =
    views.filter((item) => item.status === "active").reduce((sum, item) => sum + item.remaining, 0) +
    topupRemaining;
  return {
    balance,
    cost: SHORTS_POINT_COST,
    after: Math.max(0, balance - SHORTS_POINT_COST),
    grants: views,
    topups,
    topupRemaining,
  };
}

export async function spendPoints(db: Sql, userId: string, cost = SHORTS_POINT_COST, now = new Date()) {
  await ensurePointSchema(db);
  const run = async (tx: Sql) => {
    const current = await readPointBalance(tx, userId, now);
    if (current.balance < cost) {
      return {
        ok: false as const,
        error: "포인트가 부족해요. 기간이 끝나기 전에 추가 충전을 받을 수 있어요.",
        points: current,
      };
    }
    const plan = planPointSpend(
      current.grants
        .filter((grant) => grant.status === "active" && grant.remaining > 0)
        .map((grant) => ({ id: grant.id, remaining: grant.remaining, periodStart: grant.periodStart })),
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
        error: "포인트가 부족해요. 기간이 끝나기 전에 추가 충전을 받을 수 있어요.",
        points: current,
      };
    }
    for (const take of plan.cycleTakes) {
      await tx`
        update member_point_cycles
        set spent = spent + ${take.take}, updated_at = now()
        where service_grant_id = ${take.id}::uuid
          and period_start = ${take.periodStart}::timestamptz
          and charged - spent >= ${take.take}
      `;
    }
    for (const take of plan.topupTakes) {
      await tx`
        update member_point_topups
        set remaining = remaining - ${take.take}
        where id = ${take.id}::uuid and remaining >= ${take.take}
      `;
    }
    if (plan.cycleTakes.length + plan.topupTakes.length === 0 && cost > 0) {
      return {
        ok: false as const,
        error: "포인트가 부족해요. 기간이 끝나기 전에 추가 충전을 받을 수 있어요.",
        points: await readPointBalance(tx, userId, now),
      };
    }
    return { ok: true as const, points: await readPointBalance(tx, userId, now) };
  };
  if ("begin" in db && typeof db.begin === "function") {
    return db.begin((tx) => run(tx));
  }
  return run(db);
}

export async function refundPoints(db: Sql, userId: string, cost = SHORTS_POINT_COST, now = new Date()) {
  await ensurePointSchema(db);
  const current = await readPointBalance(db, userId, now);
  let left = cost;
  for (const grant of current.grants) {
    if (left <= 0 || grant.spent <= 0) continue;
    const give = Math.min(grant.spent, left);
    await db`
      update member_point_cycles
      set spent = greatest(spent - ${give}, 0), updated_at = now()
      where service_grant_id = ${grant.id}::uuid
        and period_start = ${grant.periodStart}::timestamptz
        and spent >= ${give}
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
  await ensurePointSchema(db);
  const rows = await db`
    select id, status, period, point_amount
    from member_service_grants
    where id = ${grantId}::uuid and user_id = ${userId}::uuid
    limit 1
  `;
  const grant = rows[0];
  if (!grant) return { error: "서비스 권한을 찾지 못했어요" };
  if (String(grant["status"]) !== "active") return { error: "사용 중인 서비스에만 충전할 수 있어요" };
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
