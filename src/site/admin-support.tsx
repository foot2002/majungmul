import { useEffect, useState } from "react";
import { HELP_FAQ_CHIPS } from "@/majungmul/help-faq";
import { NOTICE_CATEGORIES, noticeBodyHtml, noticeCategoryLabel } from "@/majungmul/notice-text";

type Tab = "inquiries" | "partners" | "notices" | "faqs";
const FAQ_CATEGORIES = HELP_FAQ_CHIPS.filter((item) => item !== "자주 묻는");

type InquiryRow = {
  id: string;
  title: string;
  categoryLabel: string;
  shop: string;
  replyEmail?: string;
  createdAt: string;
  status: "received" | "answered";
};

type InquiryDetail = InquiryRow & {
  body: string;
  replyEmail: string;
  answerBody: string | null;
  adminMemo: string | null;
  context: Record<string, string> | null;
  photos?: { key: string; name?: string; url?: string; downloadUrl?: string }[];
};

type PartnerRow = {
  id: string;
  company: string;
  contactName: string;
  phone: string;
  email: string;
  typeLabel: string;
  status: "new" | "contacted" | "done";
  statusLabel: string;
  region: string;
  storeCount: number | null;
  body: string;
  adminMemo: string | null;
  answerBody: string | null;
  answeredAt: string | null;
  createdAt: string;
};

type NoticeRow = {
  id: string;
  category: string;
  categoryLabel: string;
  title: string;
  body: string;
  isImportant: boolean;
  showFrom: string | null;
  showUntil: string | null;
  hiddenAt: string | null;
};

type FaqRow = {
  id: string;
  slug: string;
  category: string;
  frequent: boolean;
  question: string;
  answer: string;
  sortOrder: number;
  hiddenAt: string | null;
};

function stamp(value: string) {
  return new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function dayLabel(value = new Date()) {
  return value.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
}

function localValue(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function matchesQuery(query: string, ...parts: Array<string | number | null | undefined>) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return parts.some((part) => String(part ?? "").toLowerCase().includes(needle));
}

async function supportAdminRequest(path: string, init?: RequestInit) {
  const response = await fetch(path, init);
  if (response.status !== 401) return response;
  // Legacy support endpoints also return 401 on a DB outage. Confirm expiry before redirecting.
  try {
    const session = await fetch("/api/auth/admin", { credentials: "include", cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (session.status === 401) window.location.replace("/admin/login");
    if (!session.ok) return session;
    return new Response(JSON.stringify({ ok: false, error: "요청을 완료하지 못했어요. 잠시 후 다시 시도해 주세요." }), { status: 503, headers: { "content-type": "application/json" } });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요." }), { status: 503, headers: { "content-type": "application/json" } });
  }
}

export function AdminSupport({ onDenied, initialTab = "inquiries", hideTabs = false }: { onDenied?: () => void; initialTab?: Tab; hideTabs?: boolean }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [filter, setFilter] = useState<"received" | "answered">("received");
  const [partnerFilter, setPartnerFilter] = useState<PartnerRow["status"]>("new");
  const [query, setQuery] = useState("");
  const [fresh, setFresh] = useState(0);
  const [partnerFresh, setPartnerFresh] = useState(0);
  const [rows, setRows] = useState<InquiryRow[]>([]);
  const [open, setOpen] = useState<InquiryDetail | null>(null);
  const [answer, setAnswer] = useState("");
  const [memo, setMemo] = useState("");
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [partnerMemo, setPartnerMemo] = useState("");
  const [partnerAnswer, setPartnerAnswer] = useState("");
  const [partnerStatus, setPartnerStatus] = useState<PartnerRow["status"]>("new");
  const [notices, setNotices] = useState<NoticeRow[]>([]);
  const [noticeId, setNoticeId] = useState("");
  const [category, setCategory] = useState("notice");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [important, setImportant] = useState(false);
  const [showFrom, setShowFrom] = useState("");
  const [showUntil, setShowUntil] = useState("");
  const [preview, setPreview] = useState(false);
  const [noticeHidden, setNoticeHidden] = useState(false);
  const [faqs, setFaqs] = useState<FaqRow[]>([]);
  const [faqId, setFaqId] = useState("");
  const [faqCategory, setFaqCategory] = useState("시작하기");
  const [faqQuestion, setFaqQuestion] = useState("");
  const [faqAnswer, setFaqAnswer] = useState("");
  const [faqFrequent, setFaqFrequent] = useState(false);
  const [faqSort, setFaqSort] = useState(0);
  const [faqHidden, setFaqHidden] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [photoView, setPhotoView] = useState<{ url: string; downloadUrl?: string; name?: string } | null>(null);

  async function loadInquiries(next = filter) {
    const res = await supportAdminRequest(`/api/support/admin?status=${next}`, { credentials: "include" });
    const data = await res.json();
    if (res.status === 401 || res.status === 403) {
      onDenied?.();
      throw new Error(data.error || "관리자만 볼 수 있어요.");
    }
    if (!data.ok) throw new Error(data.error || "문의를 불러오지 못했어요.");
    setFresh(data.fresh || 0);
    setRows(data.inquiries || []);
  }

  async function openInquiry(id: string) {
    const res = await supportAdminRequest(`/api/support/admin?id=${encodeURIComponent(id)}`, { credentials: "include" });
    const data = await res.json();
    if (!data.ok) {
      setError(data.error || "문의를 불러오지 못했어요.");
      return;
    }
    setOpen(data.inquiry);
    setAnswer(data.inquiry.answerBody || "");
    setMemo(data.inquiry.adminMemo || "");
    setPhotoView(null);
  }

  async function loadPartners() {
    const res = await supportAdminRequest("/api/partners/admin", { credentials: "include" });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "제휴 문의를 불러오지 못했어요.");
    setPartnerFresh(data.fresh || 0);
    setPartners(data.leads || []);
  }

  async function loadNotices() {
    const res = await supportAdminRequest("/api/notices/admin", { credentials: "include" });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "공지를 불러오지 못했어요.");
    setNotices(data.notices || []);
  }

  async function loadFaqs() {
    const res = await supportAdminRequest("/api/faqs/admin", { credentials: "include" });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "자주 묻는 질문을 불러오지 못했어요.");
    setFaqs(data.faqs || []);
  }

  useEffect(() => {
    void loadInquiries(filter).catch((reason: Error) => setError(reason.message));
  }, [filter]);

  useEffect(() => {
    void loadPartners().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (tab === "partners") void loadPartners().catch((reason: Error) => setError(reason.message));
    if (tab === "notices") void loadNotices().catch((reason: Error) => setError(reason.message));
    if (tab === "faqs") void loadFaqs().catch((reason: Error) => setError(reason.message));
    setQuery("");
  }, [tab]);

  async function saveInquiry(kind: "memo" | "answer") {
    if (!open) return;
    setError("");
    const res = await supportAdminRequest("/api/support/admin", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(kind === "memo" ? { id: open.id, memo } : { id: open.id, memo, answer }),
    });
    const data = await res.json();
    if (!data.ok) {
      setError(data.error || "저장하지 못했어요.");
      return;
    }
    setNotice(kind === "memo" ? "메모를 저장했어요." : "답변을 보냈어요.");
    await loadInquiries(filter);
    await openInquiry(open.id);
  }

  async function openPartner(row: PartnerRow) {
    setPartner(row);
    setPartnerMemo(row.adminMemo || "");
    setPartnerAnswer(row.answerBody || "");
    setPartnerStatus(row.status);
    setError("");
  }

  async function savePartner(kind: "memo" | "answer") {
    if (!partner) return;
    setError("");
    const res = await supportAdminRequest("/api/partners/admin", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        kind === "answer"
          ? { id: partner.id, status: partnerStatus, memo: partnerMemo, answer: partnerAnswer }
          : { id: partner.id, status: partnerStatus, memo: partnerMemo },
      ),
    });
    const data = await res.json();
    if (!data.ok) {
      setError(data.error || "저장하지 못했어요.");
      return;
    }
    setNotice(kind === "answer" ? (partner.email ? "답변을 보냈어요." : "답변을 저장했어요. 이메일이 없어 메일로는 보내지 않았어요.") : "저장했어요.");
    await loadPartners();
    if (data.lead) await openPartner(data.lead);
  }

  function editNotice(row?: NoticeRow) {
    setPreview(false);
    setNoticeId(row?.id || "");
    setCategory(row?.category || "notice");
    setTitle(row?.title || "");
    setBody(row?.body || "");
    setImportant(Boolean(row?.isImportant));
    setShowFrom(localValue(row?.showFrom || null));
    setShowUntil(localValue(row?.showUntil || null));
    setNoticeHidden(Boolean(row?.hiddenAt));
  }

  async function saveNotice(action: "save" | "hide" | "publish" | "delete" = "save") {
    if (action === "delete" && !window.confirm("이 공지를 삭제할까요? 삭제하면 목록에서 사라져요.")) return;
    setError("");
    const res = await supportAdminRequest("/api/notices/admin", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        action === "hide"
          ? { id: noticeId, hide: true }
          : action === "publish"
            ? { id: noticeId, publish: true }
            : action === "delete"
              ? { id: noticeId, delete: true }
              : {
                  id: noticeId || undefined,
                  category,
                  title,
                  body,
                  isImportant: important,
                  showFrom: showFrom ? new Date(showFrom).toISOString() : null,
                  showUntil: showUntil ? new Date(showUntil).toISOString() : null,
                },
      ),
    });
    const data = await res.json();
    if (!data.ok) {
      setError(data.error || "저장하지 못했어요.");
      return;
    }
    if (action === "delete") {
      setNotice("공지를 삭제했어요.");
      editNotice();
      await loadNotices();
      return;
    }
    setNotice(action === "hide" ? "공지를 내렸어요." : action === "publish" ? "공지를 다시 올렸어요." : "공지를 저장했어요.");
    if (data.notice?.id) setNoticeId(data.notice.id);
    if (data.notice) setNoticeHidden(Boolean(data.notice.hiddenAt));
    await loadNotices();
  }

  function editFaq(row?: FaqRow) {
    setFaqId(row?.id || "");
    setFaqCategory(row?.category || "시작하기");
    setFaqQuestion(row?.question || "");
    setFaqAnswer(row?.answer || "");
    setFaqFrequent(Boolean(row?.frequent));
    setFaqSort(row?.sortOrder || faqs.length + 1);
    setFaqHidden(Boolean(row?.hiddenAt));
  }

  async function saveFaq(action: "save" | "hide" | "publish" | "delete" = "save") {
    if (action === "delete" && !window.confirm("이 질문을 삭제할까요? 삭제하면 목록에서 사라져요.")) return;
    setError("");
    const res = await supportAdminRequest("/api/faqs/admin", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        action === "hide"
          ? { id: faqId, hide: true }
          : action === "publish"
            ? { id: faqId, publish: true }
            : action === "delete"
              ? { id: faqId, delete: true }
              : {
                  id: faqId || undefined,
                  category: faqCategory,
                  frequent: faqFrequent,
                  question: faqQuestion,
                  answer: faqAnswer,
                  sortOrder: faqSort,
                },
      ),
    });
    const data = await res.json();
    if (!data.ok) {
      setError(data.error || "저장하지 못했어요.");
      return;
    }
    if (action === "delete") {
      setNotice("질문을 삭제했어요.");
      editFaq();
      await loadFaqs();
      return;
    }
    setNotice(action === "hide" ? "질문을 내렸어요." : action === "publish" ? "질문을 다시 올렸어요." : "질문을 저장했어요.");
    if (data.faq?.id) setFaqId(data.faq.id);
    if (data.faq) setFaqHidden(Boolean(data.faq.hiddenAt));
    await loadFaqs();
  }

  const visibleInquiries = rows.filter((row) => matchesQuery(query, row.title, row.categoryLabel, row.shop, row.replyEmail, stamp(row.createdAt)));
  const partnerCounts = {
    new: partners.filter((row) => row.status === "new").length,
    contacted: partners.filter((row) => row.status === "contacted").length,
    done: partners.filter((row) => row.status === "done").length,
  };
  const visiblePartners = partners.filter(
    (row) => row.status === partnerFilter && matchesQuery(query, row.company, row.contactName, row.phone, row.email, row.typeLabel, row.region, row.body, row.statusLabel),
  );
  const visibleNotices = notices.filter((row) => matchesQuery(query, row.title, row.body, row.categoryLabel, row.hiddenAt ? "내림" : "게시"));
  const visibleFaqs = faqs.filter((row) => matchesQuery(query, row.question, row.answer, row.category, row.hiddenAt ? "내림" : "게시"));

  return (
    <div className="mj-cs-admin">
      <header className="mj-cs-admin-top">
        <b>관리자</b>
        <span>{tab === "notices" ? "공지" : tab === "faqs" ? "자주 묻는 질문" : tab === "partners" ? "제휴" : "문의"}</span>
      </header>
      <div className="mj-cs-admin-body">
        <aside>
          {hideTabs ? null : (
            <div className="mj-cs-tab-groups">
              <div className="mj-cs-tabs">
                <button type="button" className={tab === "notices" ? "is-on" : ""} onClick={() => setTab("notices")}>
                  공지
                </button>
                <button type="button" className={tab === "faqs" ? "is-on" : ""} onClick={() => setTab("faqs")}>
                  자주 묻는 질문
                </button>
              </div>
              <div className="mj-cs-tabs">
                <button type="button" className={tab === "inquiries" ? "is-on" : ""} onClick={() => setTab("inquiries")}>
                  문의 {fresh}
                </button>
                <button type="button" className={tab === "partners" ? "is-on" : ""} onClick={() => setTab("partners")}>
                  제휴 {partnerFresh}
                </button>
              </div>
            </div>
          )}
          {tab === "inquiries" ? (
            <>
              <div className="mj-help-chips">
                <button type="button" className={filter === "received" ? "is-on" : ""} onClick={() => setFilter("received")}>
                  새 문의 {fresh}
                </button>
                <button type="button" className={filter === "answered" ? "is-on" : ""} onClick={() => setFilter("answered")}>
                  답변 완료
                </button>
              </div>
              <input className="mj-cs-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="문의 검색" />
              {visibleInquiries.map((row) => (
                <button key={row.id} type="button" className={open?.id === row.id ? "mj-cs-item is-on" : "mj-cs-item"} onClick={() => void openInquiry(row.id)}>
                  <em className={row.status === "answered" ? "mj-badge is-done" : "mj-badge is-new"}>{row.status === "received" ? "새 문의" : "답변 완료"}</em>
                  <span>
                    <b>{row.title}</b>
                    <small>
                      {row.categoryLabel} · {row.shop} · {stamp(row.createdAt)}
                    </small>
                  </span>
                </button>
              ))}
              {query.trim() && !visibleInquiries.length ? <p className="mj-cs-empty">검색 결과가 없어요.</p> : null}
            </>
          ) : null}
          {tab === "partners" ? (
            <>
              <div className="mj-help-chips">
                <button type="button" className={partnerFilter === "new" ? "is-on" : ""} onClick={() => setPartnerFilter("new")}>
                  새로 옴 {partnerCounts.new}
                </button>
                <button type="button" className={partnerFilter === "contacted" ? "is-on" : ""} onClick={() => setPartnerFilter("contacted")}>
                  연락함 {partnerCounts.contacted}
                </button>
                <button type="button" className={partnerFilter === "done" ? "is-on" : ""} onClick={() => setPartnerFilter("done")}>
                  끝 {partnerCounts.done}
                </button>
              </div>
              <input className="mj-cs-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="제휴 검색" />
              {visiblePartners.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className={partner?.id === row.id ? "mj-cs-item is-on" : "mj-cs-item"}
                  onClick={() => {
                    setNotice("");
                    openPartner(row);
                  }}
                >
                  <em className={row.status === "new" ? "mj-badge is-new" : "mj-badge is-done"}>{row.statusLabel}</em>
                  <span>
                    <b>{row.company}</b>
                    <small>
                      {row.typeLabel} · {row.contactName}
                    </small>
                  </span>
                </button>
              ))}
              {query.trim() && !visiblePartners.length ? <p className="mj-cs-empty">검색 결과가 없어요.</p> : null}
            </>
          ) : null}
          {tab === "notices" ? (
            <>
              <input className="mj-cs-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="공지 검색" />
              <button type="button" className="mj-cs-item" onClick={() => editNotice()}>
                새 공지 쓰기
              </button>
              {visibleNotices.map((row) => (
                <button key={row.id} type="button" className={noticeId === row.id ? "mj-cs-item is-on" : "mj-cs-item"} onClick={() => editNotice(row)}>
                  <em className="mj-badge">{row.categoryLabel}</em>
                  <span>
                    <b>{row.title}</b>
                    <small>{row.hiddenAt ? "내림" : row.isImportant ? "중요" : "게시"}</small>
                  </span>
                </button>
              ))}
              {query.trim() && !visibleNotices.length ? <p className="mj-cs-empty">검색 결과가 없어요.</p> : null}
            </>
          ) : null}
          {tab === "faqs" ? (
            <>
              <input className="mj-cs-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="자주 묻는 질문 검색" />
              <button type="button" className="mj-cs-item" onClick={() => editFaq()}>
                새 질문 쓰기
              </button>
              {visibleFaqs.map((row) => (
                <button key={row.id} type="button" className={faqId === row.id ? "mj-cs-item is-on" : "mj-cs-item"} onClick={() => editFaq(row)}>
                  <em className="mj-badge">{row.category}</em>
                  <span>
                    <b>{row.question}</b>
                    <small>{row.hiddenAt ? "내림" : row.frequent ? "자주 묻는" : "게시"}</small>
                  </span>
                </button>
              ))}
              {query.trim() && !visibleFaqs.length ? <p className="mj-cs-empty">검색 결과가 없어요.</p> : null}
            </>
          ) : null}
        </aside>
        <section>
          {error ? <p className="mj-ask-error">{error}</p> : null}
          {notice ? <p>{notice}</p> : null}
          {tab === "inquiries" && open ? (
            <>
              <div className="mj-sheet-meta">
                <em className="mj-badge">{open.categoryLabel}</em>
                <span>
                  {stamp(open.createdAt)} · {open.replyEmail}
                </span>
              </div>
              <h2>{open.title}</h2>
              <p>{open.body}</p>
              {open.photos?.length ? (
                <div className="mj-cs-attach">
                  {open.photos.map((photo) =>
                    photo.url ? (
                      <figure key={photo.key}>
                        <button
                          type="button"
                          onClick={() =>
                            setPhotoView({
                              url: photo.url!,
                              ...(photo.downloadUrl ? { downloadUrl: photo.downloadUrl } : {}),
                              ...(photo.name ? { name: photo.name } : {}),
                            })
                          }
                        >
                          <img src={photo.url} alt={photo.name || "첨부 사진"} />
                        </button>
                        {photo.downloadUrl ? (
                          <a href={photo.downloadUrl} download={photo.name || "photo"}>
                            다운로드
                          </a>
                        ) : null}
                      </figure>
                    ) : null,
                  )}
                </div>
              ) : null}
              {photoView ? (
                <div className="mj-cs-photo-view" onClick={() => setPhotoView(null)}>
                  <img src={photoView.url} alt={photoView.name || "첨부 사진 원본"} onClick={(event) => event.stopPropagation()} />
                  <div onClick={(event) => event.stopPropagation()}>
                    {photoView.downloadUrl ? (
                      <a href={photoView.downloadUrl} download={photoView.name || "photo"}>
                        다운로드
                      </a>
                    ) : null}
                    <button type="button" onClick={() => setPhotoView(null)}>
                      닫기
                    </button>
                  </div>
                </div>
              ) : null}
              {open.context ? (
                <div className="mj-ask-context">
                  <b>함께 온 정보</b>
                  <p>{Object.values(open.context).filter(Boolean).join(" · ")}</p>
                </div>
              ) : null}
              <label className="mj-ask-block">
                <span>메모</span>
                <textarea value={memo} onChange={(event) => setMemo(event.target.value)} />
              </label>
              <label className="mj-ask-block">
                <span>답변</span>
                <textarea value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="사장님께 보낼 답을 적어 주세요" />
              </label>
              <div className="mj-cs-actions">
                <button type="button" onClick={() => void saveInquiry("memo")}>
                  메모만 저장
                </button>
                <button type="button" className="is-primary" onClick={() => void saveInquiry("answer")}>
                  답변 보내기
                </button>
              </div>
            </>
          ) : null}
          {tab === "partners" && partner ? (
            <>
              <h2>{partner.company}</h2>
              <p>
                {partner.contactName} · {partner.phone} · {partner.email || "이메일 없음"}
              </p>
              <p>
                {partner.typeLabel} · {partner.region || "지역 없음"} · {partner.storeCount ?? 0}곳
              </p>
              <p>{partner.body}</p>
              {partner.answerBody ? (
                <div className="mj-ask-context">
                  <b>보낸 답변</b>
                  <p>{partner.answerBody}</p>
                </div>
              ) : null}
              <label className="mj-ask-block">
                <span>상태</span>
                <select value={partnerStatus} onChange={(event) => setPartnerStatus(event.target.value as PartnerRow["status"])}>
                  <option value="new">새로 옴</option>
                  <option value="contacted">연락함</option>
                  <option value="done">끝</option>
                </select>
              </label>
              <label className="mj-ask-block">
                <span>메모</span>
                <textarea value={partnerMemo} onChange={(event) => setPartnerMemo(event.target.value)} />
              </label>
              <label className="mj-ask-block">
                <span>답변</span>
                <textarea value={partnerAnswer} onChange={(event) => setPartnerAnswer(event.target.value)} placeholder="담당자에게 보낼 답을 적어 주세요" />
              </label>
              <div className="mj-cs-actions">
                <button type="button" onClick={() => void savePartner("memo")}>
                  메모만 저장
                </button>
                <button type="button" className="is-primary" onClick={() => void savePartner("answer")}>
                  답변 보내기
                </button>
              </div>
            </>
          ) : null}
          {tab === "notices" ? (
            preview ? (
              <div className="mj-cs-preview">
                <article className="mj-notice-detail">
                  <div className="mj-sheet-meta">
                    <em className={`mj-badge${category === "maintenance" ? " is-new" : category === "update" ? " is-done" : ""}`}>{noticeCategoryLabel(category)}</em>
                    <span>{dayLabel()}</span>
                  </div>
                  <h1>{title || "제목"}</h1>
                  <div dangerouslySetInnerHTML={{ __html: noticeBodyHtml(body) }} />
                </article>
                <div className="mj-cs-actions">
                  <button type="button" onClick={() => setPreview(false)}>
                    미리보기 닫기
                  </button>
                </div>
              </div>
            ) : (
              <>
                <label className="mj-ask-block">
                  <span>제목</span>
                  <input value={title} onChange={(event) => setTitle(event.target.value)} />
                </label>
                <div className="mj-help-chips">
                  {NOTICE_CATEGORIES.map((item) => (
                    <button key={item.id} type="button" className={category === item.id ? "is-on" : ""} onClick={() => setCategory(item.id)}>
                      {item.label}
                    </button>
                  ))}
                </div>
                <label className="mj-ask-block">
                  <span>본문</span>
                  <textarea value={body} onChange={(event) => setBody(event.target.value)} />
                </label>
                <label className="mj-ask-consent">
                  <input type="checkbox" checked={important} onChange={(event) => setImportant(event.target.checked)} />
                  <span>중요(오늘에 한 줄)</span>
                </label>
                <label className="mj-ask-block">
                  <span>보이는 기간 시작</span>
                  <input type="datetime-local" value={showFrom} onChange={(event) => setShowFrom(event.target.value)} />
                </label>
                <label className="mj-ask-block">
                  <span>보이는 기간 끝</span>
                  <input type="datetime-local" value={showUntil} onChange={(event) => setShowUntil(event.target.value)} />
                </label>
                <div className="mj-cs-actions">
                  <button type="button" onClick={() => setPreview(true)}>
                    미리보기
                  </button>
                  {noticeId && !noticeHidden ? (
                    <button type="button" onClick={() => void saveNotice("hide")}>
                      내리기
                    </button>
                  ) : null}
                  {noticeId && noticeHidden ? (
                    <button type="button" onClick={() => void saveNotice("publish")}>
                      다시 올리기
                    </button>
                  ) : null}
                  {noticeId ? (
                    <button type="button" className="is-danger" onClick={() => void saveNotice("delete")}>
                      삭제하기
                    </button>
                  ) : null}
                  <button type="button" className="is-primary" onClick={() => void saveNotice("save")}>
                    저장
                  </button>
                </div>
              </>
            )
          ) : null}
          {tab === "faqs" ? (
            <>
              <label className="mj-ask-block">
                <span>질문</span>
                <input value={faqQuestion} onChange={(event) => setFaqQuestion(event.target.value)} />
              </label>
              <div className="mj-help-chips">
                {FAQ_CATEGORIES.map((item) => (
                  <button key={item} type="button" className={faqCategory === item ? "is-on" : ""} onClick={() => setFaqCategory(item)}>
                    {item}
                  </button>
                ))}
              </div>
              <label className="mj-ask-block">
                <span>답</span>
                <textarea value={faqAnswer} onChange={(event) => setFaqAnswer(event.target.value)} />
              </label>
              <label className="mj-ask-consent">
                <input type="checkbox" checked={faqFrequent} onChange={(event) => setFaqFrequent(event.target.checked)} />
                <span>자주 묻는</span>
              </label>
              <div className="mj-cs-actions">
                {faqId && !faqHidden ? (
                  <button type="button" onClick={() => void saveFaq("hide")}>
                    내리기
                  </button>
                ) : null}
                {faqId && faqHidden ? (
                  <button type="button" onClick={() => void saveFaq("publish")}>
                    다시 올리기
                  </button>
                ) : null}
                {faqId ? (
                  <button type="button" className="is-danger" onClick={() => void saveFaq("delete")}>
                    삭제하기
                  </button>
                ) : null}
                <button type="button" className="is-primary" onClick={() => void saveFaq("save")}>
                  저장
                </button>
              </div>
            </>
          ) : null}
          {tab === "inquiries" && !open ? <p>왼쪽에서 문의를 골라 주세요.</p> : null}
          {tab === "partners" && !partner ? <p>왼쪽에서 제휴 문의를 골라 주세요.</p> : null}
        </section>
      </div>
    </div>
  );
}
