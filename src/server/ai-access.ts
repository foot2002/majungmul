import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookieSecureFlag, getUserFromRequest, isBlockedSession, readSessionToken } from "./auth";

export const GUEST_COOKIE = "mj_guest";
const GUEST_DAYS = 30;
const GUEST_MAX_AGE = GUEST_DAYS * 24 * 60 * 60;
const GUEST_TTL_MS = GUEST_MAX_AGE * 1000;

export type Caller = { kind: "member"; userId: string } | { kind: "guest"; key: string };

export const LOGIN_REQUIRED = "로그인이 필요해요. 무료 사용은 페이지를 다시 연 뒤 시도해 주세요.";

type Env = Record<string, string | undefined>;

export function sessionSecret(env: Env = process.env) {
  const secret = env["SESSION_SECRET"]?.trim() || "";
  if (secret.length < 16) throw new Error("SESSION_SECRET is required");
  return secret;
}

export function assertProductionSessionSecret(env: Env = process.env) {
  const prod = env["NODE_ENV"] === "production" || env["APP_ENV"] === "prod";
  if (prod) sessionSecret(env);
}

function sign(secret: string, value: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

function readCookie(request: Request, name: string) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i < 0 || part.slice(0, i).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

export function issueGuestToken(now = Date.now(), secret = sessionSecret()) {
  const key = randomBytes(32).toString("hex");
  const expiry = now + GUEST_TTL_MS;
  const payload = `${key}.${expiry}`;
  return { key, value: `${payload}.${sign(secret, payload)}`, expiry };
}

export function readGuestKey(request: Request, now = Date.now(), secret?: string) {
  const value = readCookie(request, GUEST_COOKIE);
  if (!value || !/^[a-f0-9]{64}\.\d{10,16}\.[a-f0-9]{64}$/.test(value)) return null;
  const mac = value.slice(-64);
  const payload = value.slice(0, -65);
  const dot = payload.indexOf(".");
  const key = payload.slice(0, dot);
  const expiry = Number(payload.slice(dot + 1));
  let expected: string;
  try {
    expected = sign(secret ?? sessionSecret(), payload);
  } catch {
    return null;
  }
  const actual = Buffer.from(mac, "hex");
  const signed = Buffer.from(expected, "hex");
  if (actual.length !== signed.length || !timingSafeEqual(actual, signed) || expiry <= now) return null;
  return key;
}

export function guestCookieHeader(value: string, request?: Request) {
  return `${GUEST_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${GUEST_MAX_AGE}${cookieSecureFlag(request)}`;
}

export async function resolveCaller(request: Request, now = Date.now()): Promise<Caller | null> {
  if (readSessionToken(request)) {
    try {
      if (request.headers.get("x-majungmul-mode") !== "guest") {
        const user = await getUserFromRequest(request);
        if (user) return { kind: "member", userId: user.id };
      }
      if (await isBlockedSession(request)) return null;
    } catch {
      // A broken session store must not turn into an anonymous allowance.
      return null;
    }
  }
  const key = readGuestKey(request, now);
  return key ? { kind: "guest", key } : null;
}
