import { useEffect, useMemo, useState } from "react";
import { NOTICE_CATEGORIES, noticeBodyHtml } from "@/majungmul/notice-text";
import { v2Icon } from "@/majungmul/v2-icons";
import { TalkShell, talkHref } from "./talk-chrome";

type Notice = {
  id: string;
  category: string;
  categoryLabel: string;
  title: string;
  body: string;
  publishedAt: string | null;
};

function dayLabel(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
}

export function NoticeListPage({ fromApp = false, mode }: { fromApp?: boolean; mode?: string | undefined }) {
  const [chip, setChip] = useState("전체");
  const [rows, setRows] = useState<Notice[]>([]);
  useEffect(() => {
    fetch("/api/notices")
      .then((res) => res.json())
      .then((data: { notices?: Notice[] }) => setRows(data.notices || []))
      .catch(() => undefined);
  }, []);
  const items = useMemo(() => (chip === "전체" ? rows : rows.filter((row) => row.categoryLabel === chip)), [chip, rows]);
  return (
    <TalkShell fromApp={fromApp} mode={mode} tab="notice">
      <main className="mj-help-main">
        <div className="mj-help-chips" role="group" aria-label="공지 분류">
          {["전체", ...NOTICE_CATEGORIES.map((item) => item.label)].map((label) => (
            <button key={label} type="button" aria-pressed={chip === label} className={chip === label ? "is-on" : ""} onClick={() => setChip(label)}>
              {label}
            </button>
          ))}
        </div>
        <section className="mj-help-card">
          {items.length ? (
            items.map((item) => (
              <a key={item.id} className="mj-help-row" href={talkHref(`/notice/${item.id}`, fromApp, mode)}>
                <em className={`mj-badge${item.category === "maintenance" ? " is-new" : item.category === "update" ? " is-done" : ""}`}>{item.categoryLabel}</em>
                <span>
                  <b>{item.title}</b>
                  <span>{dayLabel(item.publishedAt)}</span>
                </span>
                <span dangerouslySetInnerHTML={{ __html: v2Icon("chev", 18) }} />
              </a>
            ))
          ) : (
            <p className="mj-my-empty">아직 올라온 공지가 없어요.</p>
          )}
        </section>
      </main>
    </TalkShell>
  );
}

export function NoticeDetailPage({
  id,
  fromApp = false,
  mode,
}: {
  id: string;
  fromApp?: boolean;
  mode?: string | undefined;
}) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(`/api/notices?id=${encodeURIComponent(id)}`)
      .then((res) => res.json())
      .then((data: { ok?: boolean; notice?: Notice; error?: string }) => {
        if (!data.ok || !data.notice) setError(data.error || "공지를 찾을 수 없어요.");
        else setNotice(data.notice);
      })
      .catch(() => setError("공지를 불러오지 못했어요."));
  }, [id]);
  return (
    <TalkShell fromApp={fromApp} mode={mode} tab="notice" hideTabs detail>
      <main className="mj-help-main">
        {fromApp ? null : (
          <p>
            <a href={talkHref("/notice", fromApp, mode)}>← 공지사항</a>
          </p>
        )}
        {error ? <p>{error}</p> : null}
        {notice ? (
          <article className="mj-notice-detail">
            <div className="mj-sheet-meta">
              <em className={`mj-badge${notice.category === "maintenance" ? " is-new" : notice.category === "update" ? " is-done" : ""}`}>{notice.categoryLabel}</em>
              <span>{dayLabel(notice.publishedAt)}</span>
            </div>
            <h1>{notice.title}</h1>
            <div dangerouslySetInnerHTML={{ __html: noticeBodyHtml(notice.body) }} />
          </article>
        ) : null}
      </main>
    </TalkShell>
  );
}
