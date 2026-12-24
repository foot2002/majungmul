import { BLOCKED_ACCOUNT_MESSAGE, accountStatus, createSession, isAdminGrade, json, memberGrade, sessionCookieValue, verifyPassword } from "./auth";
import { getDb, hasDatabaseUrl } from "./db";
import { clientAddress } from "./free-quota";
import { LOGIN_LOCK_MESSAGE, loginDenied, noteLoginFailure, noteLoginSuccess } from "./login-attempts";
import { isSupportAdmin } from "./support";

export const ADMIN_LOGIN_DENIED = "관리자 권한이 있는 계정으로 로그인해 주세요.";

export function managementAccess(user: { grade: string; email: string }) {
  if (isAdminGrade(user.grade)) return "admin" as const;
  return isSupportAdmin(user.email) ? "support" as const : null;
}

export async function handlePasswordLogin(request: Request, managementOnly = false) {
  if (!hasDatabaseUrl()) {
    return json({ ok: false, error: "로그인 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 503 });
  }
  const parsed: unknown = await request.json().catch(() => null);
  const body = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  const email = String(body["email"] || "").trim().toLowerCase();
  const password = String(body["password"] || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
    return json({ ok: false, error: "이메일과 비밀번호를 입력해 주세요" }, { status: 400 });
  }
  const ip = clientAddress(request);
  if (loginDenied(ip, email)) {
    return json({ ok: false, error: LOGIN_LOCK_MESSAGE }, { status: 429 });
  }
  try {
    const db = getDb();
    const rows = await db`
      select id, email, name, password_hash, grade, account_status
      from users
      where email = ${email}
      limit 1
    `;
    const user = rows[0];
    if (!user || !verifyPassword(password, String(user["password_hash"]))) {
      noteLoginFailure(ip, email);
      return json({ ok: false, error: "이메일 또는 비밀번호가 맞지 않아요" }, { status: 401 });
    }
    if (accountStatus(user["account_status"]) === "blocked") {
      return json({ ok: false, error: BLOCKED_ACCOUNT_MESSAGE }, { status: 403 });
    }
    const grade = memberGrade(user["grade"]);
    const access = managementAccess({ grade, email: String(user["email"]) });
    if (managementOnly && !access) {
      return json({ ok: false, error: ADMIN_LOGIN_DENIED }, { status: 403 });
    }
    const { token } = await createSession(String(user["id"]));
    noteLoginSuccess(email);
    return json(
      {
        ok: true,
        admin: isAdminGrade(grade),
        ...(managementOnly ? { access } : {}),
        user: { id: user["id"], email: user["email"], name: user["name"] || "", grade },
      },
      { headers: { "set-cookie": sessionCookieValue(token, request) } },
    );
  } catch {
    return json({ ok: false, error: "로그인 정보를 확인하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
}
