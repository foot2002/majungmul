import { useEffect, useMemo, useState } from "react";
import { NOTICE_CATEGORIES, noticeBodyHtml } from "@/majungmul/notice-text";
import { TalkShell, talkHref } from "./talk-chrome";

type Notice = {
  id: string;
  category: string;
  categoryLabel: string;
  title: string;
  body: string;
  isImportant?: boolean;
  publishedAt: string | null;
};

function dayLabel(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
}

function excerpt(body: string) {
  return body.replace(/\*\*/g, "").split(/\n/).map((line) => line.trim()).find(Boolean) || "";
}

function badgeClass(category: string) {
  return `mj-badge${category === "maintenance" ? " is-new" : category === "update" ? " is-done" : ""}`;
}

const NOTICE_CHIPS = ["전체", ...NOTICE_CATEGORIES.map((item) => item.label)];

function NoticeChips({
  chip,
  onSelect,
}: {
  chip: string;
  onSelect: (label: string) => void;
}) {
  return (
    <div className="mj-help-chips" role="group" aria-label="공지 분류">
      {NOTICE_CHIPS.map((label) => (
        <button key={label} type="button" aria-pressed={chip === label} className={chip === label ? "is-on" : ""} onClick={() => onSelect(label)}>
          {label}
        </button>
      ))}
    </div>
  );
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
        <NoticeChips chip={chip} onSelect={setChip} />
        <section className="mj-notice-list">
          {items.length ? (
            items.map((item) => (
              <a key={item.id} className="mj-notice-row" href={talkHref(`/notice/${item.id}`, fromApp, mode)}>
                <div className="mj-notice-row-top">
                  <em className={badgeClass(item.category)}>{item.categoryLabel}</em>
                  {item.isImportant ? <em className="mj-badge is-new">중요</em> : null}
                  <span>{dayLabel(item.publishedAt)}</span>
                </div>
                <b>{item.title}</b>
                {excerpt(item.body) ? <p>{excerpt(item.body)}</p> : null}
              </a>
            ))
          ) : (
            <p className="mj-notice-empty">아직 올라온 공지가 없어요.</p>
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
  const chip = notice?.categoryLabel || "전체";
  return (
    <TalkShell fromApp={fromApp} mode={mode} tab="notice" detail={fromApp}>
      <main className="mj-help-main">
        <NoticeChips
          chip={chip}
          onSelect={() => {
            location.assign(talkHref("/notice", fromApp, mode));
          }}
        />
        {fromApp ? null : (
          <p className="mj-notice-back">
            <a href={talkHref("/notice", fromApp, mode)}>← 공지사항</a>
          </p>
        )}
        {error ? <p className="mj-notice-empty">{error}</p> : null}
        {notice ? (
          <article className="mj-notice-detail">
            <div className="mj-sheet-meta">
              <em className={badgeClass(notice.category)}>{notice.categoryLabel}</em>
              {notice.isImportant ? <em className="mj-badge is-new">중요</em> : null}
              <span>{dayLabel(notice.publishedAt)}</span>
            </div>
            <h1>{notice.title}</h1>
            <div className="mj-notice-body" dangerouslySetInnerHTML={{ __html: noticeBodyHtml(notice.body) }} />
          </article>
        ) : null}
      </main>
    </TalkShell>
  );
}
