import { clearSessionCookie, destroySession, getUserFromRequest, json, readSessionToken } from "./auth";
import { ADMIN_LOGIN_DENIED, handlePasswordLogin, managementAccess } from "./auth-login";
import { hasDatabaseUrl } from "./db";

function noStore(response: Response) {
  response.headers.set("cache-control", "no-store");
  return response;
}

export async function handleAdminSession(request: Request) {
  try {
    if (!hasDatabaseUrl()) throw new Error("Database unavailable");
    const user = await getUserFromRequest(request);
    if (!user) return noStore(json({ ok: false, error: "관리자 계정으로 로그인해 주세요." }, { status: 401 }));
    const access = managementAccess(user);
    if (!access) return noStore(json({ ok: false, error: ADMIN_LOGIN_DENIED }, { status: 403 }));
    return noStore(json({ ok: true, access }));
  } catch {
    return noStore(json({ ok: false, error: "관리자 권한을 확인하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 503 }));
  }
}

function sameOrigin(request: Request) {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto");
  if (proto === "https" || proto === "http") url.protocol = `${proto}:`;
  const origin = request.headers.get("origin");
  return request.headers.get("sec-fetch-site") !== "cross-site" && (!origin || origin === url.origin);
}

export async function handleAdminLogin(request: Request) {
  if (!sameOrigin(request)) {
    return noStore(json({ ok: false, error: "로그인 화면에서 다시 시도해 주세요." }, { status: 403 }));
  }
  return noStore(await handlePasswordLogin(request, true));
}

export async function handleAdminLogout(request: Request) {
  if (!sameOrigin(request)) return noStore(json({ ok: false, error: "관리 화면에서 다시 시도해 주세요." }, { status: 403 }));
  try {
    await destroySession(readSessionToken(request));
    return noStore(json({ ok: true }, { headers: { "set-cookie": clearSessionCookie(request) } }));
  } catch {
    // Keep the cookie until revocation succeeds, so the same session can be retried.
    return noStore(json({ ok: false, error: "로그아웃을 완료하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 503 }));
  }
}
