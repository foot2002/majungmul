import { noticeCategoryLabel } from "@/majungmul/notice-text";
import { partnerStatusLabel, partnerTypeLabel, type PartnerStatus } from "@/majungmul/partner-labels";
import { getUserFromRequest, json } from "./auth";
import { hasDatabaseUrl } from "./db";
import { clientAddress } from "./free-quota";
import { sendMail } from "./mail";
import { createPostgresFaqStore, publicFaq, type Faq, type FaqStore } from "./faqs";
import { createPostgresNoticeStore, type Notice, type NoticeStore } from "./notices";
import { createPostgresPartnerStore, submitPartner, type PartnerStore } from "./partners";
import { hashSupportIp } from "./support";
import { managementAccess } from "./management-access";

function originOk(request: Request) {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto");
  if (proto === "https" || proto === "http") url.protocol = `${proto}:`;
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  if (request.method !== "GET" && request.headers.get("origin") && request.headers.get("origin") !== url.origin) return false;
  return true;
}

function publicNotice(row: Notice) {
  return {
    id: row.id,
    category: row.category,
    categoryLabel: noticeCategoryLabel(row.category),
    title: row.title,
    body: row.body,
    isImportant: row.isImportant,
    publishedAt: row.publishedAt,
    showFrom: row.showFrom,
    showUntil: row.showUntil,
    hiddenAt: row.hiddenAt,
  };
}

async function requireCsAdmin(request: Request, email?: string | null) {
  const user = email !== undefined ? (email ? { email } : null) : hasDatabaseUrl() ? await getUserFromRequest(request).catch(() => null) : null;
  if (!user) return json({ ok: false, error: "로그인해 주세요." }, { status: 401 });
  if (!managementAccess(user)) return json({ ok: false, error: "관리자만 볼 수 있어요." }, { status: 403 });
  return user;
}

export async function handleNotices(request: Request, store?: NoticeStore) {
  if (!originOk(request)) return json({ ok: false, error: "잘못된 요청이에요." }, { status: 403 });
  if (!store && !hasDatabaseUrl()) return json({ ok: true, notices: [], notice: null });
  const db = store || createPostgresNoticeStore();
  try {
    const url = new URL(request.url);
    if (url.searchParams.get("banner") === "1") {
      const notice = await db.home();
      return json({ ok: true, notice: notice ? publicNotice(notice) : null });
    }
    const id = url.searchParams.get("id");
    if (id) {
      const notice = await db.getPublic(id);
      if (!notice) return json({ ok: false, error: "공지를 찾을 수 없어요." }, { status: 404 });
      return json({ ok: true, notice: publicNotice(notice) });
    }
    const notices = await db.listPublic();
    return json({ ok: true, notices: notices.map(publicNotice) });
  } catch (error) {
    console.error("[notices]", error instanceof Error ? error.name : "NoticeError");
    return json({ ok: false, error: "공지를 불러오지 못했어요." }, { status: 500 });
  }
}

export async function handleNoticeAdmin(request: Request, deps: { store?: NoticeStore; email?: string | null } = {}) {
  if (!originOk(request)) return json({ ok: false, error: "잘못된 요청이에요." }, { status: 403 });
  const admin = await requireCsAdmin(request, deps.email);
  if (admin instanceof Response) return admin;
  if (!deps.store && !hasDatabaseUrl()) return json({ ok: false, error: "공지를 저장할 연결이 없어요." }, { status: 503 });
  const store = deps.store || createPostgresNoticeStore();
  try {
    if (request.method === "GET") {
      const id = new URL(request.url).searchParams.get("id");
      if (id) {
        const notice = await store.getAdmin(id);
        if (!notice) return json({ ok: false, error: "공지를 찾을 수 없어요." }, { status: 404 });
        return json({ ok: true, notice: publicNotice(notice) });
      }
      return json({ ok: true, notices: (await store.listAdmin()).map(publicNotice) });
    }
    const body = (await request.json().catch(() => ({}))) as {
      id?: string;
      category?: string;
      title?: string;
      body?: string;
      isImportant?: boolean;
      showFrom?: string | null;
      showUntil?: string | null;
      hide?: boolean;
      publish?: boolean;
      delete?: boolean;
    };
    if (body.delete && body.id) {
      const removed = await store.remove(body.id);
      if (!removed) return json({ ok: false, error: "공지를 찾을 수 없어요." }, { status: 404 });
      return json({ ok: true });
    }
    if (body.hide && body.id) {
      const hidden = await store.hide(body.id);
      if (!hidden) return json({ ok: false, error: "공지를 찾을 수 없어요." }, { status: 404 });
      const notice = await store.getAdmin(body.id);
      return json({ ok: true, notice: notice ? publicNotice(notice) : undefined });
    }
    if (body.publish && body.id) {
      const published = await store.publish(body.id);
      if (!published) return json({ ok: false, error: "공지를 찾을 수 없어요." }, { status: 404 });
      const notice = await store.getAdmin(body.id);
      return json({ ok: true, notice: notice ? publicNotice(notice) : undefined });
    }
    const notice = await store.save({
      ...(body.id ? { id: body.id } : {}),
      category: String(body.category || ""),
      title: String(body.title || ""),
      body: String(body.body || ""),
      isImportant: Boolean(body.isImportant),
      showFrom: body.showFrom || null,
      showUntil: body.showUntil || null,
    });
    return json({ ok: true, notice: publicNotice(notice) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "공지를 저장하지 못했어요.";
    return json({ ok: false, error: message }, { status: 400 });
  }
}

function adminFaq(row: Faq) {
  return {
    ...publicFaq(row),
    id: row.id,
    slug: row.slug,
    sortOrder: row.sortOrder,
    hiddenAt: row.hiddenAt,
  };
}

export async function handleFaqs(request: Request, store?: FaqStore) {
  if (!originOk(request)) return json({ ok: false, error: "잘못된 요청이에요." }, { status: 403 });
  if (!store && !hasDatabaseUrl()) return json({ ok: true, faqs: [] });
  const db = store || createPostgresFaqStore();
  try {
    const faqs = await db.listPublic();
    return json({ ok: true, faqs: faqs.map(publicFaq) });
  } catch (error) {
    console.error("[faqs]", error instanceof Error ? error.name : "FaqError");
    return json({ ok: false, error: "자주 묻는 질문을 불러오지 못했어요." }, { status: 500 });
  }
}

export async function handleFaqAdmin(request: Request, deps: { store?: FaqStore; email?: string | null } = {}) {
  if (!originOk(request)) return json({ ok: false, error: "잘못된 요청이에요." }, { status: 403 });
  const admin = await requireCsAdmin(request, deps.email);
  if (admin instanceof Response) return admin;
  if (!deps.store && !hasDatabaseUrl()) return json({ ok: false, error: "자주 묻는 질문을 저장할 연결이 없어요." }, { status: 503 });
  const store = deps.store || createPostgresFaqStore();
  try {
    if (request.method === "GET") {
      const id = new URL(request.url).searchParams.get("id");
      if (id) {
        const faq = await store.getAdmin(id);
        if (!faq) return json({ ok: false, error: "질문을 찾을 수 없어요." }, { status: 404 });
        return json({ ok: true, faq: adminFaq(faq) });
      }
      return json({ ok: true, faqs: (await store.listAdmin()).map(adminFaq) });
    }
    const body = (await request.json().catch(() => ({}))) as {
      id?: string;
      slug?: string;
      category?: string;
      frequent?: boolean;
      question?: string;
      answer?: string;
      sortOrder?: number;
      hide?: boolean;
      publish?: boolean;
      delete?: boolean;
    };
    if (body.delete && body.id) {
      const removed = await store.remove(body.id);
      if (!removed) return json({ ok: false, error: "질문을 찾을 수 없어요." }, { status: 404 });
      return json({ ok: true });
    }
    if (body.hide && body.id) {
      const hidden = await store.hide(body.id);
      if (!hidden) return json({ ok: false, error: "질문을 찾을 수 없어요." }, { status: 404 });
      const faq = await store.getAdmin(body.id);
      return json({ ok: true, faq: faq ? adminFaq(faq) : undefined });
    }
    if (body.publish && body.id) {
      const published = await store.publish(body.id);
      if (!published) return json({ ok: false, error: "질문을 찾을 수 없어요." }, { status: 404 });
      const faq = await store.getAdmin(body.id);
      return json({ ok: true, faq: faq ? adminFaq(faq) : undefined });
    }
    const faq = await store.save({
      ...(body.id ? { id: body.id } : {}),
      ...(body.slug ? { slug: body.slug } : {}),
      category: String(body.category || ""),
      frequent: Boolean(body.frequent),
      question: String(body.question || ""),
      answer: String(body.answer || ""),
      ...(Number.isFinite(Number(body.sortOrder)) ? { sortOrder: Number(body.sortOrder) } : {}),
    });
    return json({ ok: true, faq: adminFaq(faq) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "질문을 저장하지 못했어요.";
    return json({ ok: false, error: message }, { status: 400 });
  }
}

export async function handlePartners(request: Request, store?: PartnerStore) {
  if (!originOk(request)) return json({ ok: false, error: "잘못된 요청이에요." }, { status: 403 });
  if (request.method !== "POST") return json({ ok: false, error: "지원하지 않는 요청이에요." }, { status: 405 });
  if (!store && !hasDatabaseUrl()) return json({ ok: false, error: "문의를 저장할 연결이 없어요." }, { status: 503 });
  const db = store || createPostgresPartnerStore();
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const saved = await submitPartner(db, {
      company: String(body["company"] || ""),
      contactName: String(body["contactName"] || ""),
      phone: String(body["phone"] || ""),
      email: String(body["email"] || ""),
      type: String(body["type"] || ""),
      region: String(body["region"] || ""),
      storeCount: String(body["storeCount"] || ""),
      body: String(body["body"] || ""),
      consent: Boolean(body["consent"]),
      honeypot: String(body["honeypot"] || ""),
      ipHash: hashSupportIp(clientAddress(request)),
    });
    if (!saved.ok) return json({ ok: false, error: saved.error }, { status: 400 });
    if (!saved.ignored) {
      try {
        await sendMail({
          to: "customer@wiseinc.co.kr",
          subject: `[마중물ON 제휴] ${saved.lead.company}`,
          text: `${saved.lead.company}\n${saved.lead.contactName}\n${saved.lead.phone}\n${saved.lead.email}\n${partnerTypeLabel(saved.lead.type)}\n${saved.lead.body}`,
        });
      } catch (error) {
        console.error("[partners.mail]", error instanceof Error ? error.name : "MailError");
      }
    }
    return json({ ok: true, ignored: saved.ignored });
  } catch (error) {
    console.error("[partners]", error instanceof Error ? error.name : "PartnerError");
    return json({ ok: false, error: "문의를 저장하지 못했어요." }, { status: 500 });
  }
}

export async function handlePartnerAdmin(request: Request, deps: { store?: PartnerStore; email?: string | null } = {}) {
  if (!originOk(request)) return json({ ok: false, error: "잘못된 요청이에요." }, { status: 403 });
  const admin = await requireCsAdmin(request, deps.email);
  if (admin instanceof Response) return admin;
  if (!deps.store && !hasDatabaseUrl()) return json({ ok: false, error: "문의를 불러올 연결이 없어요." }, { status: 503 });
  const store = deps.store || createPostgresPartnerStore();
  try {
    if (request.method === "GET") {
      const id = new URL(request.url).searchParams.get("id");
      if (id) {
        const lead = await store.getAdmin(id);
        if (!lead) return json({ ok: false, error: "문의를 찾을 수 없어요." }, { status: 404 });
        return json({ ok: true, lead: { ...lead, typeLabel: partnerTypeLabel(lead.type), statusLabel: partnerStatusLabel(lead.status) } });
      }
      const leads = await store.listAdmin();
      return json({
        ok: true,
        fresh: leads.filter((item) => item.status === "new").length,
        leads: leads.map((lead) => ({ ...lead, typeLabel: partnerTypeLabel(lead.type), statusLabel: partnerStatusLabel(lead.status) })),
      });
    }
    const body = (await request.json().catch(() => ({}))) as { id?: string; status?: string; memo?: string; answer?: string };
    if (!body.id) return json({ ok: false, error: "문의를 확인해 주세요." }, { status: 400 });
    const memo = String(body.memo || "").trim().slice(0, 2000);
    const answer = String(body.answer || "").trim();
    if (answer) {
      if (answer.length < 2) return json({ ok: false, error: "답변을 적어 주세요." }, { status: 400 });
      const current = await store.getAdmin(body.id);
      if (!current) return json({ ok: false, error: "문의를 찾을 수 없어요." }, { status: 404 });
      const status: PartnerStatus = body.status === "done" || current.status === "done" ? "done" : "contacted";
      await store.saveAdmin(body.id, status, memo);
      const lead = await store.saveAnswer(body.id, answer.slice(0, 4000), admin.email);
      if (!lead) return json({ ok: false, error: "문의를 찾을 수 없어요." }, { status: 404 });
      if (lead.email) {
        try {
          await sendMail({
            to: lead.email,
            subject: `[마중물ON] 제휴·총판 문의에 답이 왔어요`,
            text: `${lead.company}\n${lead.body || ""}\n\n답변\n${lead.answerBody || ""}`,
          });
        } catch (error) {
          console.error("[partners.mail]", error instanceof Error ? error.name : "MailError");
        }
      }
      return json({ ok: true, lead: { ...lead, typeLabel: partnerTypeLabel(lead.type), statusLabel: partnerStatusLabel(lead.status) } });
    }
    const status: PartnerStatus = body.status === "contacted" || body.status === "done" ? body.status : "new";
    const lead = await store.saveAdmin(body.id, status, memo);
    if (!lead) return json({ ok: false, error: "문의를 찾을 수 없어요." }, { status: 404 });
    return json({ ok: true, lead: { ...lead, typeLabel: partnerTypeLabel(lead.type), statusLabel: partnerStatusLabel(lead.status) } });
  } catch (error) {
    console.error("[partners.admin]", error instanceof Error ? error.name : "PartnerError");
    return json({ ok: false, error: "문의를 불러오지 못했어요." }, { status: 500 });
  }
}
