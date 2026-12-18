import { createFileRoute } from "@tanstack/react-router";
import {
  adminOverview,
  deleteMemberPost,
  deleteService,
  listMembers,
  listPosts,
  memberDetail,
  parseServiceInput,
  readSettings,
  resetMemberPassword,
  saveDefaults,
  saveMemberAccountStatus,
  updateMemberPaymentGrant,
  saveFreeLimit,
  saveMemberGrade,
  saveMemberGrant,
  saveService,
  setEntitlement,
} from "@/server/admin";
import { topUpPoints } from "@/server/points";
import { getUserFromRequest, isAdminGrade, json } from "@/server/auth";
import { getDb, hasDatabaseUrl } from "@/server/db";
import { listFreeUseMonitoring, setFreeIpBlock } from "@/server/free-quota";
import { parseGrantInput } from "@/server/post-quota";

async function requireAdmin(request: Request) {
  if (!hasDatabaseUrl()) return json({ ok: false, error: "DATABASE_URL missing" }, { status: 503 });
  const user = await getUserFromRequest(request);
  if (!user) return json({ ok: false, error: "로그인해 주세요" }, { status: 401 });
  if (!isAdminGrade(user.grade)) {
    return json({ ok: false, error: "관리자만 볼 수 있어요" }, { status: 403 });
  }
  return user;
}

export const Route = createFileRoute("/api/admin")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const admin = await requireAdmin(request);
        if (admin instanceof Response) return admin;
        const url = new URL(request.url);
        const section = url.searchParams.get("section") || "overview";
        try {
          const db = getDb();
          if (section === "overview") return json({ ok: true, overview: await adminOverview(db) });
          if (section === "members") {
            const listed = await listMembers(db, {
              q: url.searchParams.get("q") || "",
              grade: url.searchParams.get("grade") || "",
              status: url.searchParams.get("status") || "",
              serviceId: url.searchParams.get("service") || "",
            });
            return json({ ok: true, members: listed.members, services: listed.services });
          }
          if (section === "member") {
            const detail = await memberDetail(db, url.searchParams.get("userId") || "");
            if (!detail) return json({ ok: false, error: "회원을 찾지 못했어요" }, { status: 404 });
            return json({ ok: true, ...detail });
          }
          if (section === "posts") {
            return json({ ok: true, posts: await listPosts(db, url.searchParams.get("q") || "") });
          }
          if (section === "settings") return json({ ok: true, ...(await readSettings(db)) });
          if (section === "freeUse") return json({ ok: true, ...(await listFreeUseMonitoring(db)) });
          return json({ ok: false, error: "알 수 없는 화면이에요" }, { status: 400 });
        } catch (error) {
          console.error("[admin GET]", error instanceof Error ? error.message : String(error));
          return json({ ok: false, error: "관리 정보를 불러오지 못했어요" }, { status: 500 });
        }
      },
      PATCH: async ({ request }) => {
        const admin = await requireAdmin(request);
        if (admin instanceof Response) return admin;
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const section = String(body["section"] || "");
        try {
          const db = getDb();
          if (section === "grade") {
            const saved = await saveMemberGrade(db, String(body["userId"] || ""), String(body["grade"] || ""));
            if (!saved) return json({ ok: false, error: "회원 등급을 저장하지 못했어요" }, { status: 400 });
            if ("error" in saved) return json({ ok: false, error: saved.error }, { status: 400 });
            return json({ ok: true, grade: saved.grade });
          }
          if (section === "passwordReset") {
            const saved = await resetMemberPassword(db, String(body["userId"] || ""));
            if (!saved.ok) return json({ ok: false, error: saved.error }, { status: 400 });
            return json({ ok: true, password: saved.password, mailed: saved.mailed });
          }
          if (section === "accountStatus") {
            const saved = await saveMemberAccountStatus(
              db,
              String(body["userId"] || ""),
              String(body["status"] || ""),
              admin.id,
            );
            if (!saved) return json({ ok: false, error: "회원 상태를 저장하지 못했어요" }, { status: 400 });
            if ("error" in saved) return json({ ok: false, error: saved.error }, { status: 400 });
            return json({ ok: true, accountStatus: saved.accountStatus });
          }
          if (section === "grant") {
            const parsed = parseGrantInput(body);
            if (!parsed.grant) return json({ ok: false, error: parsed.error }, { status: 400 });
            const saved = await saveMemberGrant(db, String(body["userId"] || ""), parsed.grant);
            if (!saved) return json({ ok: false, error: "회원을 찾지 못했어요" }, { status: 404 });
            return json({ ok: true, grant: saved });
          }
          if (section === "defaults") {
            const parsed = parseGrantInput(body);
            if (!parsed.grant) return json({ ok: false, error: parsed.error }, { status: 400 });
            return json({ ok: true, defaults: await saveDefaults(db, parsed.grant) });
          }
          if (section === "service") {
            const parsed = parseServiceInput(body);
            if (!parsed.service) return json({ ok: false, error: parsed.error }, { status: 400 });
            const id = await saveService(db, body["id"] ? String(body["id"]) : null, parsed.service);
            if (!id) return json({ ok: false, error: "서비스를 저장하지 못했어요" }, { status: 404 });
            return json({ ok: true, id });
          }
          if (section === "points") {
            const saved = await topUpPoints(
              db,
              String(body["userId"] || ""),
              String(body["grantId"] || ""),
              Number(body["amount"]),
            );
            if ("error" in saved && saved.error) {
              return json({ ok: false, error: saved.error }, { status: 400 });
            }
            return json({ ok: true, points: saved.points });
          }
          if (section === "paymentGrant") {
            const saved = await updateMemberPaymentGrant(db, String(body["userId"] || ""), String(body["paymentId"] || ""), body);
            if (!saved.ok) return json({ ok: false, error: saved.error }, { status: 400 });
            return json({ ok: true });
          }
          if (section === "entitlement") {
            const saved = await setEntitlement(
              db,
              String(body["userId"] || ""),
              String(body["serviceId"] || ""),
              body["active"] !== false,
            );
            if (!saved) return json({ ok: false, error: "서비스 권한을 부여하지 못했어요" }, { status: 404 });
            return json({ ok: true, entitlement: saved });
          }
          if (section === "freeBlock") {
            const saved = await setFreeIpBlock(
              db,
              String(body["ip"] || ""),
              body["blocked"] !== false,
              admin.id,
            );
            if (!saved) return json({ ok: false, error: "차단할 IP 주소를 확인해 주세요" }, { status: 400 });
            return json({ ok: true, block: saved });
          }
          if (section === "free") {
            const createLimit = Number(body["createLimit"]);
            if (!Number.isInteger(createLimit) || createLimit < 0 || createLimit > 10000) {
              return json({ ok: false, error: "무료 사용 횟수는 0부터 10000까지예요" }, { status: 400 });
            }
            return json({ ok: true, freeLimit: await saveFreeLimit(db, createLimit) });
          }
          return json({ ok: false, error: "알 수 없는 저장이에요" }, { status: 400 });
        } catch (error) {
          console.error("[admin PATCH]", error instanceof Error ? error.message : String(error));
          return json({ ok: false, error: "저장에 실패했어요" }, { status: 500 });
        }
      },
      DELETE: async ({ request }) => {
        const admin = await requireAdmin(request);
        if (admin instanceof Response) return admin;
        const url = new URL(request.url);
        const section = url.searchParams.get("section") || "";
        try {
          const db = getDb();
          if (section === "post") {
            const removed = await deleteMemberPost(
              db,
              url.searchParams.get("userId") || "",
              url.searchParams.get("postId") || "",
            );
            if (!removed) return json({ ok: false, error: "글을 지우지 못했어요" }, { status: 404 });
            return json({ ok: true });
          }
          if (section === "service") {
            const removed = await deleteService(db, url.searchParams.get("id") || "");
            if (!removed.ok) return json({ ok: false, error: removed.error }, { status: 400 });
            return json({ ok: true });
          }
          return json({ ok: false, error: "알 수 없는 삭제예요" }, { status: 400 });
        } catch (error) {
          console.error("[admin DELETE]", error instanceof Error ? error.message : String(error));
          return json({ ok: false, error: "삭제에 실패했어요" }, { status: 500 });
        }
      },
    },
  },
});
