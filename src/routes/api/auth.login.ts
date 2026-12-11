import { createFileRoute } from "@tanstack/react-router";
import { createSession, isAdminGrade, json, memberGrade, sessionCookieValue, verifyPassword } from "@/server/auth";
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
        try {
          const db = getDb();
          const rows = await db`
            select id, email, name, password_hash, grade
            from users
            where email = ${email}
            limit 1
          `;
          const user = rows[0];
          if (!user || !verifyPassword(password, String(user["password_hash"]))) {
            return json({ ok: false, error: "이메일 또는 비밀번호가 맞지 않아요" }, { status: 401 });
          }
          const grade = memberGrade(user["grade"]);
          const { token } = await createSession(String(user["id"]));
          return json(
            { ok: true, admin: isAdminGrade(grade), user: { id: user["id"], email: user["email"], name: user["name"] || "", grade } },
            { headers: { "set-cookie": sessionCookieValue(token) } },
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
