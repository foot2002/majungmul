import { cookieSecureFlag, getUserFromRequest, json } from "./auth";
import { clientAddress } from "./free-quota";
import { sendMail } from "./mail";
import { hasDatabaseUrl } from "./db";
import { managementAccess } from "./management-access";
import {
  categoryLabel,
  cleanSupportContext,
  createPostgresSupportStore,
  hashSupportIp,
  inquiryTitle,
  submitInquiry,
  type SupportAttachment,
  type SupportInquiry,
  type SupportStore,
} from "./support";
import { isOwnedSupportPhoto, putSupportPhoto, readLocalSupportPhoto, supportPhotoDisposition, supportPhotoUrl } from "./support-photos";

export const SUPPORT_GUEST_COOKIE = "mj_support_id";
const GUEST_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readCookie(request: Request, name: string) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== name) continue;
    return decodeURIComponent(part.slice(i + 1));
  }
  return "";
}

export function readSupportGuestId(request: Request) {
  const own = readCookie(request, SUPPORT_GUEST_COOKIE);
  if (GUEST_RE.test(own)) return own;
  const free = readCookie(request, "mj_free_key");
  if (GUEST_RE.test(free)) return free;
  return "";
}

export function supportGuestCookie(id: string, request?: Request) {
  return `${SUPPORT_GUEST_COOKIE}=${encodeURIComponent(id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${cookieSecureFlag(request)}`;
}

function originOk(request: Request) {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto");
  if (proto === "https" || proto === "http") url.protocol = `${proto}:`;
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  if (request.method !== "GET" && request.headers.get("origin") && request.headers.get("origin") !== url.origin) return false;
  return true;
}

function publicInquiry(row: SupportInquiry) {
  return {
    id: row.id,
    category: row.category,
    categoryLabel: categoryLabel(row.category),
    title: inquiryTitle(row.body),
    body: row.body,
    status: row.status,
    statusLabel: row.status === "answered" ? "답변 완료" : "접수됨",
    answerBody: row.answerBody,
    answeredAt: row.answeredAt,
    helpful: row.helpful,
    createdAt: row.createdAt,
    attachments: row.attachments.map((file) => ({ key: file.key, name: file.name, type: file.type })),
  };
}

async function ownerOf(request: Request) {
  const user = hasDatabaseUrl() ? await getUserFromRequest(request).catch(() => null) : null;
  let guestId = readSupportGuestId(request);
  let setCookie = "";
  if (!user && !guestId) {
    guestId = crypto.randomUUID();
    setCookie = supportGuestCookie(guestId, request);
  }
  return { user, guestId: user ? null : guestId, setCookie };
}

function withCookie(data: unknown, setCookie: string, status = 200) {
  return json(data, setCookie ? { status, headers: { "set-cookie": setCookie } } : { status });
}

async function notifyNew(inquiry: SupportInquiry) {
  const lines = [
    `종류: ${categoryLabel(inquiry.category)}`,
    `답 받을 이메일: ${inquiry.replyEmail}`,
    "",
    inquiry.body,
  ];
  if (inquiry.context) {
    lines.push("", "함께 온 정보");
    for (const [key, value] of Object.entries(inquiry.context)) lines.push(`${key}: ${value}`);
  }
  try {
    await sendMail({
      to: "customer@wiseinc.co.kr",
      subject: `[마중물ON 문의] ${categoryLabel(inquiry.category)} · ${inquiryTitle(inquiry.body)}`,
      text: lines.join("\n"),
    });
  } catch (error) {
    console.error("[support.mail]", error instanceof Error ? error.name : "MailError");
  }
}

async function notifyAnswer(inquiry: SupportInquiry) {
  try {
    await sendMail({
      to: inquiry.replyEmail,
      subject: `[마중물ON] 문의에 답이 왔어요`,
      text: `${inquiry.body}\n\n답변\n${inquiry.answerBody || ""}`,
    });
  } catch (error) {
    console.error("[support.mail]", error instanceof Error ? error.name : "MailError");
  }
}

export async function handleSupportSession(request: Request) {
  if (!originOk(request)) return json({ ok: false, error: "잘못된 요청이에요." }, { status: 403 });
  const owner = await ownerOf(request);
  return withCookie(
    {
      ok: true,
      email: owner.user?.email || "",
      member: Boolean(owner.user),
      admin: Boolean(managementAccess(owner.user)),
    },
    owner.setCookie,
  );
}

export async function handleSupportInquiries(request: Request, store?: SupportStore) {
  if (!originOk(request)) return json({ ok: false, error: "잘못된 요청이에요." }, { status: 403 });
  if (!store && !hasDatabaseUrl()) return json({ ok: false, error: "문의를 저장할 연결이 없어요." }, { status: 503 });
  const db = store || createPostgresSupportStore();
  const owner = await ownerOf(request);
  const who = { userId: owner.user?.id || null, guestId: owner.guestId };
  try {
    if (request.method === "GET") {
      const id = new URL(request.url).searchParams.get("id");
      if (id) {
        const row = await db.getMine(id, who);
        if (!row) return withCookie({ ok: false, error: "문의를 찾을 수 없어요." }, owner.setCookie, 404);
        return withCookie({ ok: true, inquiry: publicInquiry(row) }, owner.setCookie);
      }
      const rows = await db.listMine(who);
      return withCookie({ ok: true, inquiries: rows.map(publicInquiry) }, owner.setCookie);
    }
    if (request.method === "PATCH") {
      const body = (await request.json().catch(() => ({}))) as { id?: string; helpful?: boolean };
      if (!body.id) return withCookie({ ok: false, error: "문의를 확인해 주세요." }, owner.setCookie, 400);
      const saved = await db.setHelpful(body.id, who, body.helpful !== false);
      if (!saved) return withCookie({ ok: false, error: "문의를 찾을 수 없어요." }, owner.setCookie, 404);
      return withCookie({ ok: true }, owner.setCookie);
    }
    if (request.method !== "POST") return json({ ok: false, error: "지원하지 않는 요청이에요." }, { status: 405 });
    const body = (await request.json().catch(() => ({}))) as {
      category?: string;
      body?: string;
      replyEmail?: string;
      attachments?: SupportAttachment[];
      context?: unknown;
      honeypot?: string;
      guestConsent?: boolean;
      omitContext?: boolean;
    };
    const ownerId = owner.user?.id || owner.guestId || "";
    const attachments = (Array.isArray(body.attachments) ? body.attachments : [])
      .filter((file) => file && isOwnedSupportPhoto(String(file.key || ""), ownerId))
      .slice(0, 3);
    const saved = await submitInquiry(db, {
      userId: owner.user?.id || null,
      guestId: owner.guestId,
      category: String(body.category || ""),
      body: String(body.body || ""),
      replyEmail: String(body.replyEmail || owner.user?.email || ""),
      attachments,
      context: body.omitContext ? null : cleanSupportContext(body.context),
      ipHash: hashSupportIp(clientAddress(request)),
      honeypot: String(body.honeypot || ""),
      guestConsent: Boolean(body.guestConsent),
    });
    if (!saved.ok) return withCookie({ ok: false, error: saved.error }, owner.setCookie, 400);
    if (!saved.ignored) await notifyNew(saved.inquiry);
    return withCookie({ ok: true, ignored: saved.ignored }, owner.setCookie);
  } catch (error) {
    console.error("[support.inquiries]", error instanceof Error ? error.name : "SupportError");
    return withCookie({ ok: false, error: "문의를 저장하지 못했어요. 잠시 후 다시 시도해 주세요." }, owner.setCookie, 500);
  }
}

export async function handleSupportPhotos(request: Request) {
  if (!originOk(request)) return json({ ok: false, error: "잘못된 요청이에요." }, { status: 403 });
  const owner = await ownerOf(request);
  const ownerId = owner.user?.id || owner.guestId || "";
  try {
    if (request.method === "GET") {
      const key = new URL(request.url).searchParams.get("key") || "";
      const admin = Boolean(managementAccess(owner.user));
      if (!admin && !isOwnedSupportPhoto(key, ownerId)) {
        return withCookie({ ok: false, error: "사진을 볼 수 없어요." }, owner.setCookie, 403);
      }
      if (new URL(request.url).searchParams.get("file") === "1") {
        const local = await readLocalSupportPhoto(key);
        if (!local) return withCookie({ ok: false, error: "사진을 불러오지 못했어요." }, owner.setCookie, 404);
        const download = new URL(request.url).searchParams.get("download") === "1";
        const filename = new URL(request.url).searchParams.get("name") || "photo";
        return new Response(local.bytes, {
          headers: {
            "content-type": local.type,
            "cache-control": "private, max-age=60",
            ...(download ? { "content-disposition": supportPhotoDisposition(filename) } : {}),
            ...(owner.setCookie ? { "set-cookie": owner.setCookie } : {}),
          },
        });
      }
      const url = await supportPhotoUrl(key);
      if (!url) return withCookie({ ok: false, error: "사진을 불러오지 못했어요." }, owner.setCookie, 503);
      return withCookie({ ok: true, url }, owner.setCookie);
    }
    if (request.method !== "POST") return json({ ok: false, error: "지원하지 않는 요청이에요." }, { status: 405 });
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return withCookie({ ok: false, error: "사진을 골라 주세요." }, owner.setCookie, 400);
    const bytes = Buffer.from(await file.arrayBuffer());
    const saved = await putSupportPhoto(ownerId, { name: file.name, type: file.type, bytes });
    if (!saved.ok) return withCookie({ ok: false, error: saved.error }, owner.setCookie, 400);
    return withCookie({ ok: true, attachment: saved.attachment }, owner.setCookie);
  } catch (error) {
    console.error("[support.photos]", error instanceof Error ? error.name : "PhotoError");
    return withCookie({ ok: false, error: "사진을 올리지 못했어요." }, owner.setCookie, 500);
  }
}

export async function handleSupportAdmin(
  request: Request,
  deps: { store?: SupportStore; email?: string | null } = {},
) {
  if (!originOk(request)) return json({ ok: false, error: "잘못된 요청이에요." }, { status: 403 });
  const user = deps.email !== undefined ? (deps.email ? { email: deps.email, id: "test" } : null) : hasDatabaseUrl() ? await getUserFromRequest(request).catch(() => null) : null;
  if (!user) return json({ ok: false, error: "로그인해 주세요." }, { status: 401 });
  if (!managementAccess(user)) return json({ ok: false, error: "관리자만 볼 수 있어요." }, { status: 403 });
  if (!deps.store && !hasDatabaseUrl()) return json({ ok: false, error: "문의를 불러올 연결이 없어요." }, { status: 503 });
  const store = deps.store || createPostgresSupportStore();
  try {
    if (request.method === "GET") {
      const url = new URL(request.url);
      const id = url.searchParams.get("id");
      if (id) {
        const row = await store.getAdmin(id);
        if (!row) return json({ ok: false, error: "문의를 찾을 수 없어요." }, { status: 404 });
        const photos = [];
        for (const file of row.attachments) {
          photos.push({
            ...file,
            url: await supportPhotoUrl(file.key).catch(() => ""),
            downloadUrl: await supportPhotoUrl(file.key, { filename: file.name || "photo" }).catch(() => ""),
          });
        }
        return json({
          ok: true,
          inquiry: { ...publicInquiry(row), replyEmail: row.replyEmail, context: row.context, adminMemo: row.adminMemo, photos },
        });
      }
      const status = url.searchParams.get("status") === "answered" ? "answered" : "received";
      const rows = await store.listAdmin(status);
      const fresh = await store.listAdmin("received");
      return json({
        ok: true,
        fresh: fresh.length,
        inquiries: rows.map((row) => ({
          ...publicInquiry(row),
          replyEmail: row.replyEmail,
          shop: row.context?.["shop"] || (row.userId ? "회원" : "비회원"),
        })),
      });
    }
    if (request.method !== "PATCH") return json({ ok: false, error: "지원하지 않는 요청이에요." }, { status: 405 });
    const body = (await request.json().catch(() => ({}))) as { id?: string; memo?: string; answer?: string };
    if (!body.id) return json({ ok: false, error: "문의를 확인해 주세요." }, { status: 400 });
    if (typeof body.memo === "string" && !body.answer) {
      const saved = await store.saveMemo(body.id, body.memo.trim().slice(0, 2000));
      if (!saved) return json({ ok: false, error: "문의를 찾을 수 없어요." }, { status: 404 });
      return json({ ok: true });
    }
    const answer = String(body.answer || "").trim();
    if (answer.length < 2) return json({ ok: false, error: "답변을 적어 주세요." }, { status: 400 });
    if (typeof body.memo === "string") await store.saveMemo(body.id, body.memo.trim().slice(0, 2000));
    const saved = await store.saveAnswer(body.id, answer, user.email);
    if (!saved) return json({ ok: false, error: "문의를 찾을 수 없어요." }, { status: 404 });
    await notifyAnswer(saved);
    return json({ ok: true, inquiry: publicInquiry(saved) });
  } catch (error) {
    console.error("[support.admin]", error instanceof Error ? error.name : "SupportError");
    return json({ ok: false, error: "문의를 불러오지 못했어요." }, { status: 500 });
  }
}
