import { getDb } from "./db";

export const FREE_KEY_COOKIE = "mj_free_key";
export const DEFAULT_FREE_LIMIT = 10;

const FREE_KEY_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Sql = ReturnType<typeof getDb>;

export class FreeQuotaError extends Error {
  quota: FreeQuota;

  constructor(message: string, quota: FreeQuota) {
    super(message);
    this.name = "FreeQuotaError";
    this.quota = quota;
  }
}

export type FreeQuota = { limit: number; used: number; remaining: number };
export type FreeUseResult = "reserved" | "limited" | "blocked";
export type FreeUseContext = { ip: string; userAgent: string; acceptLanguage: string };

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

export function normalizeIp(value: string) {
  let ip = value.trim().replace(/^::ffff:/i, "");
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  if (IPV4.test(ip)) return ip;
  if (ip.includes(":") && ip.length <= 45 && /^[0-9a-f:]+$/i.test(ip)) return ip.toLowerCase();
  return "";
}

export function clientAddress(request: Request) {
  const real = normalizeIp(request.headers.get("x-real-ip") || "");
  if (real) return real;
  const forwarded = (request.headers.get("x-forwarded-for") || "")
    .split(",")
    .map((item) => normalizeIp(item))
    .filter(Boolean);
  return forwarded[forwarded.length - 1] || "";
}

export function freeUseContext(request: Request): FreeUseContext {
  return {
    ip: clientAddress(request),
    userAgent: (request.headers.get("user-agent") || "").trim().slice(0, 400),
    acceptLanguage: (request.headers.get("accept-language") || "").trim().slice(0, 160),
  };
}

export function isFreeKey(value: string) {
  return FREE_KEY_RE.test(value);
}

export function readFreeKey(request: Request) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== FREE_KEY_COOKIE) continue;
    const key = decodeURIComponent(part.slice(i + 1)).trim();
    return isFreeKey(key) ? key : null;
  }
  return null;
}

export function freeQuotaView(limit: number, used: number): FreeQuota {
  const safeLimit = Math.max(0, Math.floor(Number(limit) || 0));
  const safeUsed = Math.max(0, Math.floor(Number(used) || 0));
  return { limit: safeLimit, used: safeUsed, remaining: Math.max(0, safeLimit - safeUsed) };
}

async function readLimit(db: Sql) {
  const rows = await db`select create_limit from free_use_policy where id = 1 limit 1`;
  const limit = rows[0] ? Number(rows[0]["create_limit"]) : DEFAULT_FREE_LIMIT;
  return Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : DEFAULT_FREE_LIMIT;
}

export async function readFreeQuota(db: Sql, key: string) {
  const limit = await readLimit(db);
  const rows = await db`
    select create_count from free_use_ledger where browser_key = ${key} limit 1
  `;
  return freeQuotaView(limit, rows[0] ? Number(rows[0]["create_count"]) : 0);
}

export async function reserveFreeGeneration(db: Sql, key: string) {
  return db.begin(async (tx) => {
    const limit = await readLimit(tx as unknown as Sql);
    await tx`
      insert into free_use_ledger (browser_key, create_count)
      values (${key}, 0)
      on conflict (browser_key) do nothing
    `;
    const updated = await tx`
      update free_use_ledger
      set create_count = create_count + 1, updated_at = now()
      where browser_key = ${key} and create_count < ${limit}
      returning create_count
    `;
    if (!updated[0]) {
      const current = await tx`
        select create_count from free_use_ledger where browser_key = ${key} limit 1
      `;
      const quota = freeQuotaView(limit, current[0] ? Number(current[0]["create_count"]) : limit);
      throw new FreeQuotaError(`무료 사용은 글 만들기를 ${limit}회까지 할 수 있어요.`, quota);
    }
    return freeQuotaView(limit, Number(updated[0]["create_count"]));
  });
}

export async function releaseFreeGeneration(db: Sql, key: string) {
  await db`
    update free_use_ledger
    set create_count = greatest(create_count - 1, 0), updated_at = now()
    where browser_key = ${key}
  `;
  return readFreeQuota(db, key);
}

export async function isFreeIpBlocked(db: Sql, ip: string) {
  if (!ip) return false;
  const rows = await db`select ip from free_use_ip_block where ip = ${ip} limit 1`;
  return Boolean(rows[0]);
}

export async function recordFreeUse(db: Sql, key: string, context: FreeUseContext, result: FreeUseResult) {
  await db`
    insert into free_use_event (browser_key, ip, user_agent, accept_language, result)
    values (${key}, ${context.ip}, ${context.userAgent}, ${context.acceptLanguage}, ${result})
  `;
}

export async function listFreeUseMonitoring(db: Sql) {
  const ips = await db`
    select e.ip,
           count(*) filter (where e.result = 'reserved')::int as reserved,
           count(*) filter (where e.result = 'limited')::int as limited,
           count(*) filter (where e.result = 'blocked')::int as blocked_attempts,
           count(distinct e.browser_key)::int as browsers,
           max(e.created_at) as last_at,
           exists(select 1 from free_use_ip_block b where b.ip = e.ip) as blocked
    from free_use_event e
    where e.ip <> ''
    group by e.ip
    order by reserved desc, browsers desc, last_at desc
    limit 100
  `;
  const events = await db`
    select id, browser_key, ip, user_agent, accept_language, result, created_at
    from free_use_event
    order by created_at desc
    limit 200
  `;
  return {
    ips: ips.map((row) => {
      const reserved = Number(row["reserved"] || 0);
      const browsers = Number(row["browsers"] || 0);
      return {
        ip: String(row["ip"]),
        reserved,
        limited: Number(row["limited"] || 0),
        blockedAttempts: Number(row["blocked_attempts"] || 0),
        browsers,
        lastAt: new Date(row["last_at"] as string | Date).toISOString(),
        blocked: Boolean(row["blocked"]),
        suspicious: browsers >= 3 || reserved >= 20,
      };
    }),
    events: events.map((row) => ({
      id: String(row["id"]),
      browserKey: String(row["browser_key"]),
      ip: String(row["ip"] || ""),
      userAgent: String(row["user_agent"] || ""),
      acceptLanguage: String(row["accept_language"] || ""),
      result: String(row["result"]),
      createdAt: new Date(row["created_at"] as string | Date).toISOString(),
    })),
  };
}

export async function setFreeIpBlock(db: Sql, ip: string, blocked: boolean, blockedBy: string | null) {
  const normalized = normalizeIp(ip);
  if (!normalized) return null;
  if (!blocked) {
    await db`delete from free_use_ip_block where ip = ${normalized}`;
    return { ip: normalized, blocked: false };
  }
  await db`
    insert into free_use_ip_block (ip, note, blocked_by)
    values (${normalized}, '', ${blockedBy}::uuid)
    on conflict (ip) do update
      set created_at = now(), blocked_by = excluded.blocked_by
  `;
  return { ip: normalized, blocked: true };
}

export async function updateFreeLimit(db: Sql, createLimit: number) {
  const limit = Math.max(0, Math.floor(createLimit));
  const rows = await db`
    insert into free_use_policy (id, create_limit, updated_at)
    values (1, ${limit}, now())
    on conflict (id) do update
      set create_limit = excluded.create_limit, updated_at = now()
    returning create_limit
  `;
  return Number(rows[0]?.["create_limit"] ?? limit);
}
