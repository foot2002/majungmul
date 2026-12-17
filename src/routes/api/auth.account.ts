import { createFileRoute } from "@tanstack/react-router";
import { destroyOtherSessions, getUserFromRequest, hashPassword, json, readSessionToken, verifyPassword } from "@/server/auth";
import { getDb, hasDatabaseUrl } from "@/server/db";

function validEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export const Route = createFileRoute("/api/auth/account")({
  server: {
    handlers: {
      PUT: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "unauthorized" }, { status: 401 });
          const body = (await request.json().catch(() => ({}))) as {
            name?: string;
            email?: string;
            currentPassword?: string;
            newPassword?: string;
          };
          const name = String(body.name || "")
            .trim()
            .slice(0, 80);
          const email = String(body.email || "")
            .trim()
            .toLowerCase();
          const currentPassword = String(body.currentPassword || "");
          const newPassword = String(body.newPassword || "");
          if (!validEmail(email)) {
            return json({ ok: false, error: "이메일 형식을 확인해 주세요" }, { status: 400 });
          }
          if (newPassword && newPassword.length < 8) {
            return json({ ok: false, error: "비밀번호는 8자 이상으로 해주세요" }, { status: 400 });
          }
          const emailChanged = email !== user.email;
          if ((emailChanged || newPassword) && !currentPassword) {
            return json(
              { ok: false, error: "이메일이나 비밀번호를 바꿀 때는 현재 비밀번호가 필요해요" },
              { status: 400 },
            );
          }
          const db = getDb();
          if (emailChanged || newPassword) {
            const rows = await db`
              select password_hash from users where id = ${user.id}::uuid limit 1
            `;
            const stored = rows[0] ? String(rows[0]["password_hash"] || "") : "";
            if (!stored || !verifyPassword(currentPassword, stored)) {
              return json({ ok: false, error: "현재 비밀번호가 맞지 않아요" }, { status: 400 });
            }
          }
          if (emailChanged) {
            const taken = await db`
              select id from users where email = ${email} and id <> ${user.id}::uuid limit 1
            `;
            if (taken[0]) {
              return json({ ok: false, error: "이미 가입된 이메일이에요" }, { status: 409 });
            }
          }
          const updated = newPassword
            ? await db`
                update users
                set name = ${name}, email = ${email}, password_hash = ${hashPassword(newPassword)}
                where id = ${user.id}::uuid
                returning email, name
              `
            : await db`
                update users
                set name = ${name}, email = ${email}
                where id = ${user.id}::uuid
                returning email, name
              `;
          const row = updated[0];
          if (!row) return json({ ok: false, error: "계정 저장에 실패했어요" }, { status: 500 });
          if (newPassword) await destroyOtherSessions(db, user.id, readSessionToken(request));
          return json({
            ok: true,
            user: { id: user.id, email: String(row["email"]), name: String(row["name"] || "") },
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[auth.account]", message);
          return json({ ok: false, error: "계정 저장에 실패했어요" }, { status: 500 });
        }
      },
    },
  },
});
