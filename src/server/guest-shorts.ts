import { randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";
import { resolveCaller } from "./ai-access";
import { clientAddress } from "./free-quota";
import { seoulDayStart } from "./ai-usage";
import { getDb } from "./db";

export const GUEST_SHORTS_LIMIT = 2;
export const GUEST_SHORTS_TASK = "guestShortsDone";
export const GUEST_SHORTS_USED = "가입하면 쇼츠 2편을 더 받아요";
export const GUEST_SHORTS_CAP = "오늘 무료 쇼츠가 모두 나갔어요 · 가입하면 바로 2편을 받아요";

const SHORTS_TASKS = ["shortsScript", "shortsImage", "shortsSpeech", "shortsVideo", "shortsVideoStatus", GUEST_SHORTS_TASK];

export function isGuestShortsTask(task: string) {
  return SHORTS_TASKS.includes(task);
}

export function guestShortsDailyCap(env: Record<string, string | undefined> = process.env) {
  const value = Number(env["GUEST_SHORTS_DAILY_CAP"] ?? 50);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 50;
}

export type GuestShortsQuota = {
  limit: number;
  used: number;
  remaining: number;
  dailyFull: boolean;
};

export type GuestShortsLedger = {
  countOwner(owner: string): Promise<number>;
  countIp(ip: string, since: number): Promise<number>;
  countDay(since: number): Promise<number>;
  insert(owner: string, ip: string, at: number): Promise<void>;
};

type Row = { owner: string; ip: string; at: number };

export function createMemoryGuestShorts(rows: Row[] = []): GuestShortsLedger & { rows: Row[] } {
  return {
    rows,
    async countOwner(owner) {
      return rows.filter((row) => row.owner === owner).length;
    },
    async countIp(ip, since) {
      return rows.filter((row) => row.ip === ip && row.at >= since).length;
    },
    async countDay(since) {
      return rows.filter((row) => row.at >= since).length;
    },
    async insert(owner, ip, at) {
      rows.push({ owner, ip, at });
    },
  };
}

type Sql = ReturnType<typeof getDb> | TransactionSql;

export function createPostgresGuestShorts(db: Sql = getDb()): GuestShortsLedger {
  return {
    async countOwner(owner) {
      const rows = await db`
        select count(*)::int as n from ai_usage
        where owner = ${owner} and task = ${GUEST_SHORTS_TASK} and status = 'done'
      `;
      return Number(rows[0]?.["n"] || 0);
    },
    async countIp(ip, since) {
      const rows = await db`
        select count(*)::int as n from ai_usage
        where ip = ${ip} and owner like 'guest:%' and task = ${GUEST_SHORTS_TASK}
          and status = 'done' and created_at >= ${new Date(since)}
      `;
      return Number(rows[0]?.["n"] || 0);
    },
    async countDay(since) {
      const rows = await db`
        select count(*)::int as n from ai_usage
        where owner like 'guest:%' and task = ${GUEST_SHORTS_TASK}
          and status = 'done' and created_at >= ${new Date(since)}
      `;
      return Number(rows[0]?.["n"] || 0);
    },
    async insert(owner, ip, at) {
      await db`
        insert into ai_usage (id, owner, ip, task, units, status, created_at, settled_at)
        values (${randomUUID()}::uuid, ${owner}, ${ip}, ${GUEST_SHORTS_TASK}, 1, 'done', ${new Date(at)}, ${new Date(at)})
      `;
    },
  };
}

export async function readGuestShortsQuota(
  ledger: GuestShortsLedger,
  key: string,
  ip: string,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
): Promise<GuestShortsQuota> {
  const owner = `guest:${key}`;
  const since = seoulDayStart(now);
  const used = await ledger.countOwner(owner);
  const ipUsed = ip ? await ledger.countIp(ip, since) : 0;
  const dayUsed = await ledger.countDay(since);
  const dailyFull = dayUsed >= guestShortsDailyCap(env);
  const blocked = used >= GUEST_SHORTS_LIMIT || ipUsed >= GUEST_SHORTS_LIMIT || dailyFull;
  return {
    limit: GUEST_SHORTS_LIMIT,
    used,
    remaining: blocked ? 0 : Math.max(0, GUEST_SHORTS_LIMIT - used),
    dailyFull,
  };
}

export async function assertGuestShortsAvailable(
  ledger: GuestShortsLedger,
  key: string,
  ip: string,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
) {
  const quota = await readGuestShortsQuota(ledger, key, ip, now, env);
  if (quota.dailyFull) return { ok: false as const, error: GUEST_SHORTS_CAP, quota };
  if (quota.remaining < 1) return { ok: false as const, error: GUEST_SHORTS_USED, quota };
  return { ok: true as const, quota };
}

export async function chargeGuestShorts(
  ledger: GuestShortsLedger,
  key: string,
  ip: string,
  now = Date.now(),
  env: Record<string, string | undefined> = process.env,
) {
  const gate = await assertGuestShortsAvailable(ledger, key, ip, now, env);
  if (!gate.ok) return gate;
  await ledger.insert(`guest:${key}`, ip, now);
  const quota = await readGuestShortsQuota(ledger, key, ip, now, env);
  return { ok: true as const, quota };
}

export async function chargeGuestShortsRequest(request: Request) {
  const caller = await resolveCaller(request);
  if (!caller || caller.kind !== "guest") return { ok: false as const, error: "무료 사용 확인이 필요해요." };
  return chargeGuestShorts(createPostgresGuestShorts(), caller.key, clientAddress(request));
}
