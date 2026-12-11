import { createFileRoute } from "@tanstack/react-router";
import { getUserFromRequest, isAdminGrade, json } from "@/server/auth";
import { getDb, hasDatabaseUrl } from "@/server/db";
import {
  FreeQuotaError,
  freeUseContext,
  isFreeIpBlocked,
  readFreeKey,
  readFreeQuota,
  recordFreeUse,
  releaseFreeGeneration,
  reserveFreeGeneration,
  updateFreeLimit,
} from "@/server/free-quota";

export const Route = createFileRoute("/api/free/quota")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        const key = readFreeKey(request);
        if (!key) return json({ ok: false, error: "브라우저 키가 필요해요" }, { status: 400 });
        try {
          const quota = await readFreeQuota(getDb(), key);
          return json({ ok: true, quota });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[free.quota GET]", message);
          return json({ ok: false, error: "무료 사용 횟수를 불러오지 못했어요" }, { status: 500 });
        }
      },
      POST: async ({ request }) => {
        if (!hasDatabaseUrl()) {
          return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
        }
        const key = readFreeKey(request);
        if (!key) return json({ ok: false, error: "브라우저 키가 필요해요" }, { status: 400 });
        const body = (await request.json().catch(() => ({}))) as { action?: string };
        const context = freeUseContext(request);
        try {
          const db = getDb();
          if (body.action === "release") {
            return json({ ok: true, quota: await releaseFreeGeneration(db, key) });
          }
          const remember = async (result: "reserved" | "limited" | "blocked") => {
            try {
              await recordFreeUse(db, key, context, result);
            } catch (error) {
              console.error("[free.quota log]", error instanceof Error ? error.message : String(error));
            }
          };
          if (await isFreeIpBlocked(db, context.ip)) {
            await remember("blocked");
            return json({ ok: false, error: "이 접속 환경에서는 무료 사용을 이용할 수 없어요." }, { status: 403 });
          }
          try {
            const quota = await reserveFreeGeneration(db, key);
            await remember("reserved");
            return json({ ok: true, quota });
          } catch (error) {
            if (error instanceof FreeQuotaError) {
              await remember("limited");
              return json({ ok: false, error: error.message, quota: error.quota }, { status: 409 });
            }
            throw error;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[free.quota POST]", message);
          return json({ ok: false, error: "무료 사용 횟수를 저장하지 못했어요" }, { status: 500 });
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
            return json({ ok: false, error: "횟수를 바꿀 수 있는 관리자가 아니에요" }, { status: 403 });
          }
          const body = (await request.json().catch(() => ({}))) as { createLimit?: unknown };
          const createLimit = Number(body.createLimit);
          if (!Number.isFinite(createLimit) || createLimit < 0 || createLimit > 10000) {
            return json({ ok: false, error: "생성 횟수는 0 이상의 숫자로 적어주세요" }, { status: 400 });
          }
          const limit = await updateFreeLimit(getDb(), createLimit);
          return json({ ok: true, createLimit: limit });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("[free.quota PATCH]", message);
          return json({ ok: false, error: "무료 사용 횟수 저장에 실패했어요" }, { status: 500 });
        }
      },
    },
  },
});
