import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { getDb } from "./db";

export const SESSION_COOKIE = "mj_session";
const SESSION_DAYS = 30;

export type MemberGrade = "admin" | "member";
export type AccountStatus = "active" | "blocked";
export type AuthUser = { id: string; email: string; name: string; grade: MemberGrade };
export const BLOCKED_ACCOUNT_MESSAGE = "이용이 제한된 계정이에요. 관리자에게 문의해 주세요";

export function memberGrade(value: unknown): MemberGrade {
  return value === "admin" ? "admin" : "member";
}

export function isAdminGrade(grade: string | null | undefined) {
  return grade === "admin";
}

export function accountStatus(value: unknown): AccountStatus {
  return value === "blocked" ? "blocked" : "active";
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string) {
  if (stored.startsWith("scrypt:")) {
    const [, salt, hash] = stored.split(":");
    if (!salt || !hash || !/^[a-f0-9]{64}$/i.test(hash)) return false;
    const next = scryptSync(password, salt, 32);
    const prev = Buffer.from(hash, "hex");
    return prev.length === next.length && timingSafeEqual(prev, next);
  }
  // legacy local demo hashes (browser SHA-256 with prefix)
  const legacy = createHash("sha256").update(`majungmul:${password}`).digest("hex");
  return stored === legacy || stored === `plain:${password}`;
}

export function cookieSecureFlag(request?: Request, env: NodeJS.ProcessEnv = process.env) {
  if (env["COOKIE_SECURE"] === "1" || env["NODE_ENV"] === "production") return "; Secure";
  const forwarded = request?.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded === "https") return "; Secure";
  try {
    if (request && new URL(request.url).protocol === "https:") return "; Secure";
  } catch {
    /* Request URL can be relative in tests. */
  }
  return "";
}

export function sessionCookieValue(token: string, request?: Request) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${cookieSecureFlag(request)}`;
}

export function clearSessionCookie(request?: Request) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cookieSecureFlag(request)}`;
}

export function readSessionToken(request: Request) {
  const raw = request.headers.get("cookie") || "";
  const parts = raw.split(/;\s*/);
  for (const part of parts) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k !== SESSION_COOKIE) continue;
    return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

export async function createSession(userId: string) {
  const db = getDb();
  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await db`
    insert into sessions (user_id, token_hash, expires_at)
    values (${userId}::uuid, ${tokenHash}, ${expires})
  `;
  return { token, expires };
}

export async function destroySession(token: string | null) {
  if (!token) return;
  const db = getDb();
  await db`delete from sessions where token_hash = ${hashToken(token)}`;
}

type SessionDb = (strings: TemplateStringsArray, ...values: unknown[]) => unknown;

export async function destroyOtherSessions(db: SessionDb, userId: string, currentToken: string | null) {
  const current = currentToken ? hashToken(currentToken) : "";
  await db`delete from sessions where user_id = ${userId}::uuid and token_hash <> ${current}`;
}

async function readSessionAccount(request: Request) {
  const token = readSessionToken(request);
  if (!token) return null;
  const db = getDb();
  const rows = await db`
    select u.id, u.email, u.name, u.grade, u.account_status
    from sessions s
    join users u on u.id = s.user_id
    where s.token_hash = ${hashToken(token)}
      and s.expires_at > now()
    limit 1
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    id: String(row["id"]),
    email: String(row["email"]),
    name: String(row["name"] || ""),
    grade: memberGrade(row["grade"]),
    accountStatus: accountStatus(row["account_status"]),
  };
}

export async function getUserFromRequest(request: Request): Promise<AuthUser | null> {
  const account = await readSessionAccount(request);
  if (!account || account.accountStatus === "blocked") return null;
  return { id: account.id, email: account.email, name: account.name, grade: account.grade };
}

export async function isBlockedSession(request: Request) {
  const account = await readSessionAccount(request);
  return account?.accountStatus === "blocked";
}

export function json(data: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { ...init, headers });
}
