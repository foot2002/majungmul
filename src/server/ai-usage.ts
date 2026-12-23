import { randomUUID } from "node:crypto";
import { freeQuotaView, type FreeQuota } from "./free-quota";
import { SHORTS_POINT_COST } from "./points";
import type { Caller } from "./ai-access";
import { getDb } from "./db";

export const POINT_UNITS = SHORTS_POINT_COST;
const POST_RESERVATION_MS = 10 * 60 * 1000;
const POINT_WINDOW_MS = 30 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export class AiLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiLimitError";
  }
}

export function freeLimitMessage(limit: number) {
  return `체험은 글 만들기를 ${limit}회까지 할 수 있어요.`;
}
export const IP_DAILY_LIMIT_MESSAGE = "오늘 이 접속에서는 무료 사용을 더 할 수 없어요. 내일 다시 시도해 주세요.";
export const IP_BLOCKED_MESSAGE = "이 접속 환경에서는 무료 사용을 이용할 수 없어요.";
export const MEMBER_HOURLY_MESSAGE = "요청이 많아요. 잠시 후 다시 시도해 주세요.";

type Env = Record<string, string | undefined>;

export function freeDailyIpLimit(env: Env = process.env) {
  const value = Number(env["FREE_DAILY_IP_LIMIT"] ?? 30);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 30;
}

export async function getMemberLimits(_userId: string, env: Env = process.env) {
  const value = Number(env["MEMBER_HOURLY_LIMIT"] ?? 60);
  return { hourly: Number.isFinite(value) && value > 0 ? Math.floor(value) : 60 };
}

export function seoulDayStart(now = Date.now()) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now));
  return new Date(`${day}T00:00:00+09:00`).getTime();
}

export type UsageStatus = "reserved" | "done" | "refunded";
export type UsageRecord = {
  id: string;
  owner: string;
  ip: string;
  task: string;
  units: number;
  status: UsageStatus;
  createdAt: number;
};

type UsageQueries = {
  guestLimit(): Promise<number>;
  ipBlocked(ip: string): Promise<boolean>;
  countOwner(owner: string, since: number): Promise<number>;
  countGuestPosts(owner: string, reservedSince?: number): Promise<number>;
  countGuestRequests(owner: string, ip: string, since: number): Promise<number>;
  hasRecent(owner: string, task: string, since: number, minUnits: number): Promise<boolean>;
  insert(row: UsageRecord): Promise<void>;
  mark(id: string, status: "done" | "refunded", at: number): Promise<void>;
};

export type UsageStore = UsageQueries & {
  withReservationLock<T>(owner: string, ip: string, run: (queries: UsageQueries) => Promise<T>): Promise<T>;
};

// Only these calls produce the six-channel post set. Other AI work is metered as requests.
function isPostTask(task: string) {
  return task === "drafts" || task === "photoPromotion";
}

export function ownerOf(caller: Caller) {
  return caller.kind === "member" ? `member:${caller.userId}` : `guest:${caller.key}`;
}

export function createMemoryUsageStore(options?: { limit?: number; blocked?: Set<string> }): UsageStore & {
  rows: UsageRecord[];
} {
  const rows: UsageRecord[] = [];
  const active = (row: UsageRecord, since: number) =>
    row.createdAt >= since && (row.status === "reserved" || row.status === "done");
  let pending = Promise.resolve();
  const store: UsageStore & { rows: UsageRecord[] } = {
    rows,
    withReservationLock(_owner, _ip, run) {
      const result = pending.then(() => run(store));
      pending = result.then(() => undefined, () => undefined);
      return result;
    },
    async guestLimit() {
      return options?.limit ?? 5;
    },
    async ipBlocked(ip) {
      return Boolean(ip && options?.blocked?.has(ip));
    },
    async countOwner(owner, since) {
      return rows.filter((row) => row.owner === owner && active(row, since) && row.task !== "memberShortsDone").length;
    },
    async countGuestPosts(owner, reservedSince) {
      return rows.filter((row) => {
        if (row.owner !== owner || !isPostTask(row.task)) return false;
        return row.status === "done" || (row.status === "reserved" && reservedSince !== undefined && row.createdAt >= reservedSince);
      }).length;
    },
    async countGuestRequests(owner, ip, since) {
      const attempts = rows.filter(
        (row) => row.createdAt >= since && row.owner.startsWith("guest:") && row.task !== "guestShortsDone",
      );
      const ownerCount = attempts.filter((row) => row.owner === owner).length;
      const ipCount = ip ? attempts.filter((row) => row.ip === ip).length : 0;
      return Math.max(ownerCount, ipCount);
    },
    async hasRecent(owner, task, since, minUnits) {
      return rows.some(
        (row) => row.owner === owner && row.task === task && row.units >= minUnits && active(row, since),
      );
    },
    async insert(row) {
      rows.push(row);
    },
    async mark(id, status, at) {
      const row = rows.find((item) => item.id === id && item.status === "reserved");
      if (!row) return;
      row.status = status;
      void at;
    },
  };
  return store;
}

type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Array<Record<string, unknown>>>;

let schemaReady: Promise<void> | null = null;

export function ensureAiUsageSchema(db: Sql) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await db`
        create table if not exists ai_usage (
          id uuid primary key default gen_random_uuid(),
          owner text not null,
          ip text not null default '',
          task text not null,
          units int not null default 1,
          status text not null check (status in ('reserved','done','refunded')),
          created_at timestamptz not null default now(),
          settled_at timestamptz
        )
      `;
      await db`create index if not exists ai_usage_owner_time on ai_usage(owner, created_at desc)`;
      await db`create index if not exists ai_usage_ip_time on ai_usage(ip, created_at desc)`;
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

function countOf(rows: Array<Record<string, unknown>>) {
  return Number(rows[0]?.["n"] || 0);
}

function postgresQueries(db: Sql): UsageQueries {
  const ready = () => ensureAiUsageSchema(db);
  return {
    async guestLimit() {
      await ready();
      try {
        const trial = await db`select create_limit from services where code = 'trial' limit 1`;
        const trialLimit = Number(trial[0]?.["create_limit"]);
        if (Number.isInteger(trialLimit) && trialLimit > 0) return trialLimit;
        if (trial[0]) return 5;
      } catch {
        /* The trial service is installed with the billing schema. */
      }
      try {
        const rows = await db`select create_limit from free_use_policy where id = 1 limit 1`;
        const limit = rows[0] ? Number(rows[0]["create_limit"]) : 5;
        return Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 5;
      } catch {
        return 5;
      }
    },
    async ipBlocked(ip) {
      if (!ip) return false;
      await ready();
      const rows = await db`select ip from free_use_ip_block where ip = ${ip} limit 1`;
      return Boolean(rows[0]);
    },
    async countOwner(owner, since) {
      await ready();
      const rows = await db`
        select count(*)::int as n from ai_usage
        where owner = ${owner} and status in ('reserved', 'done') and created_at >= ${new Date(since)}
          and task <> 'memberShortsDone'
      `;
      return countOf(rows);
    },
    async countGuestPosts(owner, reservedSince) {
      await ready();
      const rows = await db`
        select count(*)::int as n from ai_usage
        where owner = ${owner} and task in ('drafts', 'photoPromotion') and
          (status = 'done' or (status = 'reserved' and created_at >= ${reservedSince === undefined ? null : new Date(reservedSince)}))
      `;
      return countOf(rows);
    },
    async countGuestRequests(owner, ip, since) {
      await ready();
      const rows = await db`
        select greatest(count(*) filter (where owner = ${owner}), count(*) filter (where ip = ${ip || null}))::int as n
        from ai_usage
        where owner like 'guest:%' and (owner = ${owner} or ip = ${ip || null}) and created_at >= ${new Date(since)}
          and task <> 'guestShortsDone'
      `;
      return countOf(rows);
    },
    async hasRecent(owner, task, since, minUnits) {
      await ready();
      const rows = await db`
        select 1 as n from ai_usage
        where owner = ${owner} and task = ${task} and units >= ${minUnits}
          and status in ('reserved', 'done') and created_at >= ${new Date(since)}
        limit 1
      `;
      return Boolean(rows[0]);
    },
    async insert(row) {
      await ready();
      await db`
        insert into ai_usage (id, owner, ip, task, units, status, created_at)
        values (${row.id}::uuid, ${row.owner}, ${row.ip}, ${row.task}, ${row.units}, 'reserved', ${new Date(row.createdAt)})
      `;
    },
    async mark(id, status, at) {
      await ready();
      await db`
        update ai_usage set status = ${status}, settled_at = ${new Date(at)}
        where id = ${id}::uuid and status = 'reserved'
      `;
    },
  };
}

type TransactionalSql = Sql & { begin<T>(run: (tx: Sql) => Promise<T>): Promise<T> };

export function createPostgresUsageStore(db = getDb() as unknown as TransactionalSql): UsageStore {
  return {
    ...postgresQueries(db),
    async withReservationLock(owner, ip, run) {
      await ensureAiUsageSchema(db);
      return db.begin(async tx => {
        // Every caller takes its owner lock before the shared IP lock.
        await tx`select pg_advisory_xact_lock(hashtextextended(${owner}, 0))`;
        if (ip) await tx`select pg_advisory_xact_lock(hashtextextended(${"guest-ip:" + ip}, 0))`;
        return run(postgresQueries(tx));
      });
    },
  };
}

export type Reservation = { id: string; included: boolean; units: number; owner: string; expiresAt?: number };

export async function reserveUsage(
  store: UsageStore,
  caller: Caller,
  task: string,
  ip: string,
  options?: { now?: number; points?: boolean; env?: Env },
): Promise<Reservation> {
  const owner = ownerOf(caller);
  const guestPost = caller.kind === "guest" && isPostTask(task);
  const postLimit = guestPost ? await store.guestLimit() : 0;
  return store.withReservationLock(owner, caller.kind === "guest" ? ip : "", async queries => {
    const now = options?.now ?? Date.now();
    if (caller.kind === "guest") {
      if (ip && (await queries.ipBlocked(ip))) throw new AiLimitError(IP_BLOCKED_MESSAGE);
      if (guestPost && (await queries.countGuestPosts(owner, now - POST_RESERVATION_MS)) >= postLimit) {
        throw new AiLimitError(freeLimitMessage(postLimit));
      }
      if ((await queries.countGuestRequests(owner, ip, seoulDayStart(now))) >= freeDailyIpLimit(options?.env)) {
        throw new AiLimitError(IP_DAILY_LIMIT_MESSAGE);
      }
    } else {
      const { hourly } = await getMemberLimits(caller.userId, options?.env);
      if ((await queries.countOwner(owner, now - HOUR_MS)) >= hourly) throw new AiLimitError(MEMBER_HOURLY_MESSAGE);
    }
    const chargePoints =
      options?.points && caller.kind === "member" &&
      !(await queries.hasRecent(owner, task, now - POINT_WINDOW_MS, POINT_UNITS));
    const row: UsageRecord = {
      id: randomUUID(), owner, ip, task,
      units: chargePoints ? POINT_UNITS : 1,
      status: "reserved",
      createdAt: now,
    };
    await queries.insert(row);
    return {
      id: row.id, included: false, units: row.units, owner,
      ...(guestPost && { expiresAt: now + POST_RESERVATION_MS }),
    };
  });
}

export async function settleUsage(store: UsageStore, usage: Reservation, now: () => number = Date.now) {
  if (usage.expiresAt === undefined) {
    await store.mark(usage.id, "done", now());
    return true;
  }
  const expiresAt = usage.expiresAt;
  return store.withReservationLock(usage.owner, "", async queries => {
    const at = now();
    const valid = at <= expiresAt;
    await queries.mark(usage.id, valid ? "done" : "refunded", at);
    return valid;
  });
}

export async function refundUsage(store: UsageStore, id: string, at = Date.now()) {
  if (id === "included") return;
  await store.mark(id, "refunded", at);
}

export async function readGuestQuota(store: UsageStore, key: string): Promise<FreeQuota> {
  const limit = await store.guestLimit();
  const used = await store.countGuestPosts(`guest:${key}`);
  return freeQuotaView(limit, used);
}
