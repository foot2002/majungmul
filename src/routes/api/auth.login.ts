import { createFileRoute } from "@tanstack/react-router";
import { BLOCKED_ACCOUNT_MESSAGE, accountStatus, createSession, isAdminGrade, json, memberGrade, sessionCookieValue, verifyPassword } from "@/server/auth";
import { clientAddress } from "@/server/free-quota";
import { LOGIN_LOCK_MESSAGE, loginDenied, noteLoginFailure, noteLoginSuccess } from "@/server/login-attempts";
import { getDb, hasDatabaseUrl } from "@/server/db";

function validEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export const Route = createFileRoute("/api/auth/login")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        const body = (await request.json().catch(() => ({}))) as {
          email?: string;
          password?: string;
        };
        const email = String(body.email || "")
          .trim()
          .toLowerCase();
        const password = String(body.password || "");
        if (!validEmail(email) || !password) {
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
          noteLoginSuccess(email);
          const grade = memberGrade(user["grade"]);
          const { token } = await createSession(String(user["id"]));
          return json(
            { ok: true, admin: isAdminGrade(grade), user: { id: user["id"], email: user["email"], name: user["name"] || "", grade } },
            { headers: { "set-cookie": sessionCookieValue(token, request) } },
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[auth.login]", message);
          return json(
            { ok: false, error: "DB 조회에 실패했어요. 잠시 후 다시 시도해 주세요" },
            { status: 500 },
          );
        }
      },
    },
  },
});
