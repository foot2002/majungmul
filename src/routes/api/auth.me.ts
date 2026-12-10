import { createFileRoute } from "@tanstack/react-router";
import { getUserFromRequest, json } from "@/server/auth";
import { hasDatabaseUrl } from "@/server/db";
import { isQuotaAdmin } from "@/server/post-quota";

export const Route = createFileRoute("/api/auth/me")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, user: null, db: false });
        }
        try {
          const user = await getUserFromRequest(request);
          return json({
            ok: Boolean(user),
            db: true,
            user: user ? { id: user.id, email: user.email, name: user.name } : null,
            admin: Boolean(user && isQuotaAdmin(user.email)),
          });
        } catch {
          return json({ ok: false, user: null, db: false }, { status: 500 });
        }
      },
    },
  },
});
