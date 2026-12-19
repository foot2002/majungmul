import { useEffect, useState } from "react";
import { PublicFooter } from "./chrome";
import { HelpBar, helpHomeHref, helpQuery } from "./help-chrome";

type Inquiry = {
  id: string;
  category: string;
  categoryLabel: string;
  title: string;
  body: string;
  status: "received" | "answered";
  statusLabel: string;
  answerBody: string | null;
  answeredAt: string | null;
  helpful: boolean | null;
  createdAt: string;
};

function dayLabel(value: string) {
  return new Date(value).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
}

function stampLabel(value: string) {
  return new Date(value).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function HelpMyPage({ fromApp = false, mode }: { fromApp?: boolean; mode?: string | undefined }) {
  const [rows, setRows] = useState<Inquiry[]>([]);
  const [open, setOpen] = useState<Inquiry | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/support/inquiries", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => {
        if (!data.ok) setError(data.error || "문의를 불러오지 못했어요.");
        else setRows(data.inquiries || []);
      })
      .catch(() => setError("문의를 불러오지 못했어요."));
  }, []);

  async function markHelpful() {
    if (!open) return;
    await fetch("/api/support/inquiries", {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: open.id, helpful: true }),
    });
    setOpen({ ...open, helpful: true });
  }

  return (
    <div className={fromApp ? "mj-help mj-help-app" : "mj-help"}>
      <HelpBar title="내 문의" fromApp={fromApp} mode={mode} backHref={helpHomeHref(fromApp, mode)} />
      <main className="mj-help-main">
        {fromApp ? null : <h1>내 문의</h1>}
        {error ? <p>{error}</p> : null}
        <section className="mj-help-card">
          {rows.length ? (
            rows.map((row) => (
              <button key={row.id} type="button" className="mj-help-row mj-my-row" onClick={() => setOpen(row)}>
                <span>
                  <b>{row.title}</b>
                  <span>
                    {row.categoryLabel} · {dayLabel(row.createdAt)}
                  </span>
                </span>
                <em className={row.status === "answered" ? "mj-badge is-done" : "mj-badge"}>{row.statusLabel}</em>
              </button>
            ))
          ) : (
            <p className="mj-my-empty">아직 남긴 문의가 없어요.</p>
          )}
        </section>
      </main>
      {open ? (
        <div className="mj-sheet-back" onClick={() => setOpen(null)}>
          <div className="mj-sheet" role="dialog" aria-label="문의 자세히" onClick={(event) => event.stopPropagation()}>
            <div className="mj-sheet-bar">
              <h2>문의 자세히</h2>
              <button type="button" onClick={() => setOpen(null)}>
                닫기
              </button>
            </div>
            <div className="mj-sheet-body">
              <div className="mj-sheet-meta">
                <em className="mj-badge">{open.categoryLabel}</em>
                <span>{stampLabel(open.createdAt)}</span>
              </div>
              <b>{open.title}</b>
              <p>{open.body}</p>
              {open.answerBody ? (
                <div className="mj-sheet-answer">
                  <b>마중물ON 답변{open.answeredAt ? ` · ${stampLabel(open.answeredAt)}` : ""}</b>
                  <p>{open.answerBody}</p>
                </div>
              ) : null}
              {open.status === "answered" ? (
                <button type="button" className="mj-sheet-help" onClick={() => void markHelpful()}>
                  {open.helpful ? "도움이 됐다고 남겨 두었어요" : "도움이 됐어요"}
                </button>
              ) : null}
              <a href={`/help/ask${helpQuery(fromApp, mode, { category: open.category })}`}>다시 문의하기</a>
            </div>
          </div>
        </div>
      ) : null}
      {fromApp ? null : <PublicFooter />}
    </div>
  );
}
