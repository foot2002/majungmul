import { useEffect, useState } from "react";
import { NOTICE_CATEGORIES, noticeBodyHtml } from "@/majungmul/notice-text";

type Tab = "inquiries" | "partners" | "notices";

type InquiryRow = {
  id: string;
  title: string;
  categoryLabel: string;
  shop: string;
  createdAt: string;
  status: "received" | "answered";
};

type InquiryDetail = InquiryRow & {
  body: string;
  replyEmail: string;
  answerBody: string | null;
  adminMemo: string | null;
  context: Record<string, string> | null;
  photos?: { key: string; url?: string }[];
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

function stamp(value: string) {
  return new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function localValue(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function AdminSupport({ onDenied }: { onDenied?: () => void }) {
  const [tab, setTab] = useState<Tab>("inquiries");
  const [filter, setFilter] = useState<"received" | "answered">("received");
  const [fresh, setFresh] = useState(0);
  const [partnerFresh, setPartnerFresh] = useState(0);
  const [rows, setRows] = useState<InquiryRow[]>([]);
  const [open, setOpen] = useState<InquiryDetail | null>(null);
  const [answer, setAnswer] = useState("");
  const [memo, setMemo] = useState("");
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [partner, setPartner] = useState<PartnerRow | null>(null);
  const [partnerMemo, setPartnerMemo] = useState("");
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
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function loadInquiries(next = filter) {
    const res = await fetch(`/api/support/admin?status=${next}`, { credentials: "include" });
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
    const res = await fetch(`/api/support/admin?id=${encodeURIComponent(id)}`, { credentials: "include" });
    const data = await res.json();
    if (!data.ok) {
      setError(data.error || "문의를 불러오지 못했어요.");
      return;
    }
    setOpen(data.inquiry);
    setAnswer(data.inquiry.answerBody || "");
    setMemo(data.inquiry.adminMemo || "");
  }

  async function loadPartners() {
    const res = await fetch("/api/partners/admin", { credentials: "include" });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "제휴 문의를 불러오지 못했어요.");
    setPartnerFresh(data.fresh || 0);
    setPartners(data.leads || []);
  }

  async function loadNotices() {
    const res = await fetch("/api/notices/admin", { credentials: "include" });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "공지를 불러오지 못했어요.");
    setNotices(data.notices || []);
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
  }, [tab]);

  async function saveInquiry(kind: "memo" | "answer") {
    if (!open) return;
    setError("");
    const res = await fetch("/api/support/admin", {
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

  async function savePartner() {
    if (!partner) return;
    const res = await fetch("/api/partners/admin", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: partner.id, status: partnerStatus, memo: partnerMemo }),
    });
    const data = await res.json();
    if (!data.ok) {
      setError(data.error || "저장하지 못했어요.");
      return;
    }
    setNotice("저장했어요.");
    await loadPartners();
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
  }

  async function saveNotice(hide = false) {
    const res = await fetch("/api/notices/admin", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        hide
          ? { id: noticeId, hide: true }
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
    setNotice(hide ? "공지를 내렸어요." : "공지를 저장했어요.");
    if (data.notice?.id) setNoticeId(data.notice.id);
    await loadNotices();
  }

  return (
    <div className="mj-cs-admin">
      <header className="mj-cs-admin-top">
        <b>관리자</b>
        <span>소통하기 · 공지 · 제휴</span>
      </header>
      <div className="mj-cs-admin-body">
        <aside>
          <div className="mj-cs-tabs">
            <button type="button" className={tab === "inquiries" ? "is-on" : ""} onClick={() => setTab("inquiries")}>
              문의 {fresh}
            </button>
            <button type="button" className={tab === "partners" ? "is-on" : ""} onClick={() => setTab("partners")}>
              제휴 {partnerFresh}
            </button>
            <button type="button" className={tab === "notices" ? "is-on" : ""} onClick={() => setTab("notices")}>
              공지
            </button>
          </div>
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
              {rows.map((row) => (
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
            </>
          ) : null}
          {tab === "partners"
            ? partners.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className={partner?.id === row.id ? "mj-cs-item is-on" : "mj-cs-item"}
                  onClick={() => {
                    setPartner(row);
                    setPartnerMemo(row.adminMemo || "");
                    setPartnerStatus(row.status);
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
              ))
            : null}
          {tab === "notices" ? (
            <>
              <button type="button" className="mj-cs-item" onClick={() => editNotice()}>
                새 공지 쓰기
              </button>
              {notices.map((row) => (
                <button key={row.id} type="button" className={noticeId === row.id ? "mj-cs-item is-on" : "mj-cs-item"} onClick={() => editNotice(row)}>
                  <em className="mj-badge">{row.categoryLabel}</em>
                  <span>
                    <b>{row.title}</b>
                    <small>{row.hiddenAt ? "내림" : row.isImportant ? "중요" : "게시"}</small>
                  </span>
                </button>
              ))}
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
                <div className="mj-ask-photos">
                  {open.photos.map((photo) => (photo.url ? <img key={photo.key} src={photo.url} alt="" /> : null))}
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
              <div className="mj-cs-actions">
                <button type="button" className="is-primary" onClick={() => void savePartner()}>
                  저장
                </button>
              </div>
            </>
          ) : null}
          {tab === "notices" ? (
            preview ? (
              <article className="mj-notice-detail">
                <h2>{title || "제목"}</h2>
                <div dangerouslySetInnerHTML={{ __html: noticeBodyHtml(body) }} />
                <button type="button" onClick={() => setPreview(false)}>
                  미리보기 닫기
                </button>
              </article>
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
                  중요(오늘에 한 줄)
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
                  {noticeId ? (
                    <button type="button" onClick={() => void saveNotice(true)}>
                      내리기
                    </button>
                  ) : null}
                  <button type="button" className="is-primary" onClick={() => void saveNotice(false)}>
                    저장
                  </button>
                </div>
              </>
            )
          ) : null}
          {tab === "inquiries" && !open ? <p>왼쪽에서 문의를 골라 주세요.</p> : null}
          {tab === "partners" && !partner ? <p>왼쪽에서 제휴 문의를 골라 주세요.</p> : null}
        </section>
      </div>
    </div>
  );
}
