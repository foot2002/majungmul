import { createFileRoute } from "@tanstack/react-router";
import { getUserFromRequest, json } from "@/server/auth";
import { getDb, hasDatabaseUrl } from "@/server/db";
import { enforcePostQuota, parseStoredState, PostQuotaError } from "@/server/post-quota";

export const Route = createFileRoute("/api/shop/state")({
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
            select state from shop_state where user_id = ${user.id}::uuid limit 1
          `;
          let state = rows[0]?.["state"] ?? null;
          if (typeof state === "string") {
            try {
              state = JSON.parse(state);
            } catch {
              state = null;
            }
          }
          return json({ ok: true, state });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[shop.state GET]", message);
          return json({ ok: false, error: "가게 정보 조회에 실패했어요" }, { status: 500 });
        }
      },
      PUT: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "unauthorized" }, { status: 401 });
          const body = (await request.json().catch(() => ({}))) as { state?: unknown; expectedUserId?: string };
          if (body.expectedUserId && body.expectedUserId !== user.id)
            return json({ ok: false, error: "로그인 계정이 바뀌었어요. 화면을 새로고침해 주세요." }, { status: 409 });
          if (!body.state || typeof body.state !== "object" || Array.isArray(body.state)) {
            return json({ ok: false, error: "state required" }, { status: 400 });
          }
          const db = getDb();
          await db.begin(async (tx) => {
            const rows = await tx`
              select state from shop_state where user_id = ${user.id}::uuid limit 1 for update
            `;
            const oldState = parseStoredState(rows[0]?.["state"] ?? null);
            await enforcePostQuota(tx, user.id, oldState, body.state);
            await tx`
              insert into shop_state (user_id, state, updated_at)
              values (${user.id}::uuid, ${tx.json(body.state as Record<string, unknown>)}, now())
              on conflict (user_id) do update
                set state = excluded.state,
                    updated_at = now()
            `;
          });
          return json({ ok: true });
        } catch (error) {
          if (error instanceof PostQuotaError) {
            return json({ ok: false, error: error.message }, { status: 409 });
          }
          const message = error instanceof Error ? error.message : String(error);
          console.error("[shop.state PUT]", message);
          return json({ ok: false, error: "가게 정보 저장에 실패했어요" }, { status: 500 });
        }
      },
    },
  },
});
