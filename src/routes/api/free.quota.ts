import { createFileRoute } from "@tanstack/react-router";
import { guestCookieHeader, issueGuestToken, readGuestKey } from "@/server/ai-access";
import { createPostgresUsageStore, readGuestQuota } from "@/server/ai-usage";
import { getUserFromRequest, isAdminGrade, json } from "@/server/auth";
import { getDb, hasDatabaseUrl } from "@/server/db";
import { updateFreeLimit } from "@/server/free-quota";

async function readQuota(request: Request) {
  if (!hasDatabaseUrl()) {
    return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
  }
  let key = readGuestKey(request);
  let setCookie = "";
  if (!key) {
    try {
      const issued = issueGuestToken();
      key = issued.key;
      setCookie = guestCookieHeader(issued.value, request);
    } catch (error) {
      console.error("[free.quota]", error instanceof Error ? error.message : String(error));
      return json({ ok: false, error: "서버 서명 설정이 필요해요" }, { status: 500 });
    }
  }
  try {
    const quota = await readGuestQuota(createPostgresUsageStore(), key);
    const { clientAddress } = await import("@/server/free-quota");
    const { createPostgresGuestShorts, readGuestShortsQuota } = await import("@/server/guest-shorts");
    const shorts = await readGuestShortsQuota(createPostgresGuestShorts(), key, clientAddress(request));
    return json({ ok: true, quota: { ...quota, shortsUsed: shorts.used, shortsLimit: shorts.limit, shortsRemaining: shorts.remaining, shortsDailyFull: shorts.dailyFull } }, setCookie ? { headers: { "set-cookie": setCookie } } : {});
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[free.quota]", message);
    return json({ ok: false, error: "무료 사용 횟수를 불러오지 못했어요" }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/free/quota")({
  server: {
    handlers: {
      GET: async ({ request }) => readQuota(request),
      POST: async ({ request }) => readQuota(request),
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
