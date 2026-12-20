import { createFileRoute } from "@tanstack/react-router";
import { getUserFromRequest, isAdminGrade, json } from "@/server/auth";
import { planByCode, TRIAL } from "@/server/billing-plans";
import { getDb, hasDatabaseUrl } from "@/server/db";
import { readPointBalance, shortCount } from "@/server/points";
import {
  parseGrantInput,
  parseStoredState,
  readPostQuota,
  updateMemberGrant,
} from "@/server/post-quota";

export const Route = createFileRoute("/api/post/quota")({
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
          const quota = await readPostQuota(db, user.id, parseStoredState(rows[0]?.["state"] ?? null));
          const points = await readPointBalance(db, user.id);
          const paid = points.grants.find((grant) => grant.status === "active" && planByCode(grant.code));
          const trial = points.grants.find((grant) => grant.code === "trial" && grant.status === "active");
          const shortsLimit = paid ? paid.pointAmount : shortCount(trial?.pointAmount || TRIAL.pointAmount);
          const planLeft = paid ? paid.remaining : trial?.remaining ?? shortsLimit;
          const shortsRemaining = planLeft + (points.topupRemaining || 0);
          return json({ ok: true, quota: { ...quota, shortsLimit, shortsRemaining } });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[post.quota GET]", message);
          return json({ ok: false, error: "글 권한을 불러오지 못했어요" }, { status: 500 });
        }
      },
      PATCH: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        try {
          const user = await getUserFromRequest(request);
          if (!user) return json({ ok: false, error: "unauthorized" }, { status: 401 });
          if (!isAdminGrade(user.grade)) {
            return json(
              { ok: false, error: "권한을 바꿀 수 있는 관리자가 아니에요" },
              { status: 403 },
            );
          }
          const body = (await request.json().catch(() => ({}))) as {
            email?: string;
            status?: unknown;
            period?: unknown;
            createLimit?: unknown;
            editLimit?: unknown;
          };
          const email = String(body.email || "")
            .trim()
            .toLowerCase();
          if (!email) return json({ ok: false, error: "회원 이메일이 필요해요" }, { status: 400 });
          const parsed = parseGrantInput(body);
          if (!parsed.grant) {
            return json(
              { ok: false, error: parsed.error || "권한 값이 올바르지 않아요" },
              { status: 400 },
            );
          }
          const saved = await updateMemberGrant(getDb(), email, parsed.grant);
          if (!saved) return json({ ok: false, error: "회원을 찾지 못했어요" }, { status: 404 });
          return json({ ok: true, grant: saved });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[post.quota PATCH]", message);
          return json({ ok: false, error: "권한 저장에 실패했어요" }, { status: 500 });
        }
      },
    },
  },
});
