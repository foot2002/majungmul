export const NOTICE_CATEGORIES = [
  { id: "notice", label: "공지" },
  { id: "update", label: "업데이트" },
  { id: "maintenance", label: "점검" },
] as const;

export type NoticeCategory = (typeof NOTICE_CATEGORIES)[number]["id"];

export function noticeCategoryLabel(id: string) {
  return NOTICE_CATEGORIES.find((item) => item.id === id)?.label || "공지";
}

export function isNoticeCategory(value: string): value is NoticeCategory {
  return NOTICE_CATEGORIES.some((item) => item.id === value);
}

export function escapeNoticeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

/** Plain text, line breaks, and **bold** only. Raw HTML is escaped. */
export function noticeBodyHtml(body: string) {
  return escapeNoticeHtml(body)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .split(/\n/)
    .map((line) => `<p>${line || "<br>"}</p>`)
    .join("");
}

export function noticeIsVisible(
  notice: { publishedAt: string | null; hiddenAt: string | null; showFrom: string | null; showUntil: string | null },
  now = new Date(),
) {
  if (!notice.publishedAt || notice.hiddenAt) return false;
  const at = now.getTime();
  if (notice.showFrom && at < new Date(notice.showFrom).getTime()) return false;
  if (notice.showUntil && at > new Date(notice.showUntil).getTime()) return false;
  return true;
}

export function pickHomeNotice<T extends { isImportant: boolean; publishedAt: string | null; hiddenAt: string | null; showFrom: string | null; showUntil: string | null }>(
  notices: T[],
  now = new Date(),
) {
  return (
    notices
      .filter((item) => item.isImportant && noticeIsVisible(item, now))
      .sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)))[0] || null
  );
}
