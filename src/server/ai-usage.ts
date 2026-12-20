import { randomUUID } from "node:crypto";
import { freeQuotaView, type FreeQuota } from "./free-quota";
import { SHORTS_POINT_COST } from "./points";
import { isGuestShortsTask } from "./guest-shorts";
import type { Caller } from "./ai-access";
import { getDb } from "./db";

export const POINT_UNITS = SHORTS_POINT_COST;
const FOLLOWUP_MS = 10 * 60 * 1000;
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

export type UsageStore = {
  guestLimit(): Promise<number>;
  ipBlocked(ip: string): Promise<boolean>;
  countOwner(owner: string, since: number): Promise<number>;
  countGuestIp(ip: string, since: number): Promise<number>;
  hasRecent(owner: string, task: string, since: number, minUnits: number): Promise<boolean>;
  insert(row: UsageRecord): Promise<void>;
  mark(id: string, status: "done" | "refunded", at: number): Promise<void>;
};

export function ownerOf(caller: Caller) {
  return caller.kind === "member" ? `member:${caller.userId}` : `guest:${caller.key}`;
}

export function createMemoryUsageStore(options?: { limit?: number; blocked?: Set<string> }): UsageStore & {
  rows: UsageRecord[];
} {
  const rows: UsageRecord[] = [];
  const active = (row: UsageRecord, since: number) =>
    row.createdAt >= since && (row.status === "reserved" || row.status === "done");
  return {
    rows,
    async guestLimit() {
      return options?.limit ?? 5;
    },
    async ipBlocked(ip) {
      return Boolean(ip && options?.blocked?.has(ip));
    },
    async countOwner(owner, since) {
      return rows.filter((row) => row.owner === owner && active(row, since) && !(owner.startsWith("guest:") && isGuestShortsTask(row.task))).length;
    },
    async countGuestIp(ip, since) {
      return rows.filter((row) => row.ip === ip && row.owner.startsWith("guest:") && active(row, since) && !isGuestShortsTask(row.task)).length;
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

export function createPostgresUsageStore(db: Sql = getDb() as unknown as Sql): UsageStore {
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
      const rows = owner.startsWith("guest:")
        ? await db`
            select count(*)::int as n from ai_usage
            where owner = ${owner} and status in ('reserved', 'done') and created_at >= ${new Date(since)}
              and task not in ('shortsScript', 'shortsImage', 'shortsSpeech', 'shortsVideo', 'shortsVideoStatus', 'guestShortsDone')
          `
        : await db`
            select count(*)::int as n from ai_usage
            where owner = ${owner} and status in ('reserved', 'done') and created_at >= ${new Date(since)}
          `;
      return countOf(rows);
    },
    async countGuestIp(ip, since) {
      await ready();
      const rows = await db`
        select count(*)::int as n from ai_usage
        where ip = ${ip} and owner like 'guest:%' and status in ('reserved', 'done') and created_at >= ${new Date(since)}
          and task not in ('shortsScript', 'shortsImage', 'shortsSpeech', 'shortsVideo', 'shortsVideoStatus', 'guestShortsDone')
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

export type Reservation = { id: string; included: boolean; units: number; owner: string };

export async function reserveUsage(
  store: UsageStore,
  caller: Caller,
  task: string,
  ip: string,
  options?: { now?: number; points?: boolean; followupTask?: string; env?: Env },
): Promise<Reservation> {
  const now = options?.now ?? Date.now();
  const owner = ownerOf(caller);
  if (
    options?.followupTask &&
    (await store.hasRecent(owner, options.followupTask, now - FOLLOWUP_MS, 0))
  ) {
    return { id: "included", included: true, units: 0, owner };
  }
  if (caller.kind === "guest") {
    if (ip && (await store.ipBlocked(ip))) throw new AiLimitError(IP_BLOCKED_MESSAGE);
    const limit = await store.guestLimit();
    if ((await store.countOwner(owner, 0)) >= limit) throw new AiLimitError(freeLimitMessage(limit));
    const ipLimit = freeDailyIpLimit(options?.env);
    if (ip && (await store.countGuestIp(ip, seoulDayStart(now))) >= ipLimit) {
      throw new AiLimitError(IP_DAILY_LIMIT_MESSAGE);
    }
  } else {
    const { hourly } = await getMemberLimits(caller.userId, options?.env);
    if ((await store.countOwner(owner, now - HOUR_MS)) >= hourly) throw new AiLimitError(MEMBER_HOURLY_MESSAGE);
  }
  const chargePoints =
    Boolean(options?.points) &&
    caller.kind === "member" &&
    !(await store.hasRecent(owner, task, now - POINT_WINDOW_MS, POINT_UNITS));
  const row: UsageRecord = {
    id: randomUUID(),
    owner,
    ip,
    task,
    units: chargePoints ? POINT_UNITS : 1,
    status: "reserved",
    createdAt: now,
  };
  await store.insert(row);
  if (caller.kind === "guest") {
    const limit = await store.guestLimit();
    const ownerCount = await store.countOwner(owner, 0);
    const ipCount = ip ? await store.countGuestIp(ip, seoulDayStart(now)) : 0;
    const ipLimit = freeDailyIpLimit(options?.env);
    if (ownerCount > limit || (ip && ipCount > ipLimit)) {
      await store.mark(row.id, "refunded", now);
      throw new AiLimitError(ownerCount > limit ? freeLimitMessage(limit) : IP_DAILY_LIMIT_MESSAGE);
    }
  } else {
    const { hourly } = await getMemberLimits(caller.userId, options?.env);
    if ((await store.countOwner(owner, now - HOUR_MS)) > hourly) {
      await store.mark(row.id, "refunded", now);
      throw new AiLimitError(MEMBER_HOURLY_MESSAGE);
    }
  }
  return { id: row.id, included: false, units: row.units, owner };
}

export async function settleUsage(store: UsageStore, id: string, at = Date.now()) {
  if (id === "included") return;
  await store.mark(id, "done", at);
}

export async function refundUsage(store: UsageStore, id: string, at = Date.now()) {
  if (id === "included") return;
  await store.mark(id, "refunded", at);
}

export async function readGuestQuota(store: UsageStore, key: string): Promise<FreeQuota> {
  const limit = await store.guestLimit();
  const used = await store.countOwner(`guest:${key}`, 0);
  return freeQuotaView(limit, used);
}
