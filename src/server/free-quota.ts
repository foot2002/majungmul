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
