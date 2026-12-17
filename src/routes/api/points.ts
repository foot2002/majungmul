import { createFileRoute } from "@tanstack/react-router";
import { getUserFromRequest, json } from "@/server/auth";
import { getDb, hasDatabaseUrl } from "@/server/db";
import { readPointBalance } from "@/server/points";

export const Route = createFileRoute("/api/points")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "unauthorized" }, { status: 401 });
          const points = await readPointBalance(getDb(), user.id);
          return json({ ok: true, points });
        } catch (error) {
          console.error("[points GET]", error instanceof Error ? error.message : String(error));
          return json({ ok: false, error: "포인트를 불러오지 못했어요" }, { status: 500 });
        }
      },
      POST: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "unauthorized" }, { status: 401 });
          await request.json().catch(() => ({}));
          return json(
            { ok: false, error: "포인트는 영상을 만들 때 서버에서 차감해요." },
            { status: 400 },
          );
        } catch (error) {
          console.error("[points POST]", error instanceof Error ? error.message : String(error));
          return json({ ok: false, error: "포인트를 차감하지 못했어요" }, { status: 500 });
        }
      },
    },
  },
});
