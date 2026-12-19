import { useEffect, useState } from "react";

type Row = {
  id: string;
  title: string;
  categoryLabel: string;
  shop: string;
  createdAt: string;
  status: "received" | "answered";
  statusLabel: string;
};

type Detail = Row & {
  body: string;
  replyEmail: string;
  answerBody: string | null;
  adminMemo: string | null;
  context: Record<string, string> | null;
  photos?: { key: string; url?: string }[];
};

function stamp(value: string) {
  return new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function AdminSupport({ onDenied }: { onDenied?: () => void }) {
  const [filter, setFilter] = useState<"received" | "answered">("received");
  const [fresh, setFresh] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState<Detail | null>(null);
  const [answer, setAnswer] = useState("");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load(next = filter) {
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

  async function openOne(id: string) {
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

  useEffect(() => {
    void load(filter).catch((reason: Error) => setError(reason.message));
  }, [filter]);

  async function save(kind: "memo" | "answer") {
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
    await load(filter);
    await openOne(open.id);
  }

  return (
    <div className="mj-cs-admin">
      <header className="mj-cs-admin-top">
        <b>관리자</b>
        <span>고객센터 · 문의</span>
      </header>
      <div className="mj-cs-admin-body">
        <aside>
          <div className="mj-cs-tabs">
            <span className="is-on">문의 {fresh}</span>
          </div>
          <div className="mj-help-chips">
            <button type="button" className={filter === "received" ? "is-on" : ""} onClick={() => setFilter("received")}>
              새 문의 {fresh}
            </button>
            <button type="button" className={filter === "answered" ? "is-on" : ""} onClick={() => setFilter("answered")}>
              답변 완료
            </button>
          </div>
          {rows.map((row) => (
            <button key={row.id} type="button" className={open?.id === row.id ? "mj-cs-item is-on" : "mj-cs-item"} onClick={() => void openOne(row.id)}>
              <em className={row.status === "answered" ? "mj-badge is-done" : "mj-badge is-new"}>{row.status === "received" ? "새 문의" : "답변 완료"}</em>
              <span>
                <b>{row.title}</b>
                <small>
                  {row.categoryLabel} · {row.shop} · {stamp(row.createdAt)}
                </small>
              </span>
            </button>
          ))}
        </aside>
        <section>
          {error ? <p className="mj-ask-error">{error}</p> : null}
          {notice ? <p>{notice}</p> : null}
          {open ? (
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
                <button type="button" onClick={() => void save("memo")}>
                  메모만 저장
                </button>
                <button type="button" className="is-primary" onClick={() => void save("answer")}>
                  답변 보내기
                </button>
              </div>
              <p className="mj-cs-note">답변을 보내면 사장님 이메일과 ‘내 문의’에 함께 남아요. 이 화면은 관리자 계정에서만 열려요.</p>
            </>
          ) : (
            <p>왼쪽에서 문의를 골라 주세요.</p>
          )}
        </section>
      </div>
    </div>
  );
}
