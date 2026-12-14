import { createFileRoute } from "@tanstack/react-router";
import { getUserFromRequest, json } from "@/server/auth";
import { getDb, hasDatabaseUrl } from "@/server/db";
import { readPointBalance, spendPoints, SHORTS_POINT_COST } from "@/server/points";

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
          const body = (await request.json().catch(() => ({}))) as { action?: unknown };
          if (String(body.action || "") !== "spend") {
            return json({ ok: false, error: "알 수 없는 요청이에요" }, { status: 400 });
          }
          const result = await spendPoints(getDb(), user.id, SHORTS_POINT_COST);
          if (!result.ok) {
            return json({ ok: false, error: result.error, points: result.points }, { status: 402 });
          }
          return json({ ok: true, points: result.points });
        } catch (error) {
          console.error("[points POST]", error instanceof Error ? error.message : String(error));
          return json({ ok: false, error: "포인트를 차감하지 못했어요" }, { status: 500 });
        }
      },
    },
  },
});
