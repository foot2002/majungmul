import { createFileRoute } from "@tanstack/react-router";
import { BLOCKED_ACCOUNT_MESSAGE, clearSessionCookie, destroySession, getUserFromRequest, isAdminGrade, isBlockedSession, json, readSessionToken } from "@/server/auth";
import { hasDatabaseUrl } from "@/server/db";

export const Route = createFileRoute("/api/auth/me")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, user: null, db: false });
        }
        try {
          if (await isBlockedSession(request)) {
            await destroySession(readSessionToken(request));
            return json(
              { ok: false, db: true, user: null, blocked: true, error: BLOCKED_ACCOUNT_MESSAGE },
              { headers: { "set-cookie": clearSessionCookie(request) } },
            );
          }
          const user = await getUserFromRequest(request);
          return json({
            ok: Boolean(user),
            db: true,
            user: user ? { id: user.id, email: user.email, name: user.name } : null,
            admin: Boolean(user && isAdminGrade(user.grade)),
          });
        } catch {
          return json({ ok: false, user: null, db: false }, { status: 500 });
        }
      },
    },
  },
});
