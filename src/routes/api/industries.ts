import { createFileRoute } from "@tanstack/react-router";
import { DbConfigError, getDb, hasDatabaseUrl } from "@/server/db";
import { json } from "@/server/auth";

export const Route = createFileRoute("/api/industries")({
  server: {
    handlers: {
      GET: async () => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const db = getDb();
          const rows = await db`
            select id, status, sort_order
            from industries
            order by sort_order asc, id asc
          `;
          return json({
            ok: true,
            industries: rows.map((row) => ({
              id: String(row["id"]),
              status: String(row["status"]),
              sort: Number(row["sort_order"]) || 0,
            })),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const status = error instanceof DbConfigError ? 503 : 500;
          return json({ ok: false, error: message }, { status });
        }
      },
    },
  },
});
