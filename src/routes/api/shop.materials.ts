import { createFileRoute } from "@tanstack/react-router";
import { getUserFromRequest, json } from "@/server/auth";
import { getDb, hasDatabaseUrl } from "@/server/db";

export const Route = createFileRoute("/api/shop/materials")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "unauthorized" }, { status: 401 });
          const db = getDb();
          const rows = await db`
            select id, data from materials where user_id = ${user.id}::uuid
          `;
          const materials: Record<string, unknown> = {};
          for (const row of rows) {
            let data: unknown = row["data"];
            if (typeof data === "string") {
              try {
                data = JSON.parse(data);
              } catch {
                data = null;
              }
            }
            if (data && typeof data === "object" && !Array.isArray(data)) {
              materials[String(row["id"])] = data;
            }
          }
          return json({ ok: true, materials });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[shop.materials GET]", message);
          return json({ ok: false, error: "자료함 조회에 실패했어요" }, { status: 500 });
        }
      },
      PUT: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "unauthorized" }, { status: 401 });
          const body = (await request.json().catch(() => ({}))) as {
            id?: string;
            data?: unknown;
          };
          const id = String(body.id || "").trim();
          if (
            !id ||
            !body.data ||
            typeof body.data !== "object" ||
            Array.isArray(body.data)
          ) {
            return json({ ok: false, error: "id and data required" }, { status: 400 });
          }
          const db = getDb();
          await db`
            insert into materials (user_id, id, data, updated_at)
            values (${user.id}::uuid, ${id}, ${db.json(body.data as Record<string, unknown>)}, now())
            on conflict (user_id, id) do update
              set data = excluded.data,
                  updated_at = now()
          `;
          return json({ ok: true });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[shop.materials PUT]", message);
          return json({ ok: false, error: "자료 저장에 실패했어요" }, { status: 500 });
        }
      },
      DELETE: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "unauthorized" }, { status: 401 });
          const url = new URL(request.url);
          const id = String(url.searchParams.get("id") || "").trim();
          if (!id) return json({ ok: false, error: "id required" }, { status: 400 });
          const db = getDb();
          await db`delete from materials where user_id = ${user.id}::uuid and id = ${id}`;
          return json({ ok: true });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[shop.materials DELETE]", message);
          return json({ ok: false, error: "자료 삭제에 실패했어요" }, { status: 500 });
        }
      },
    },
  },
});
