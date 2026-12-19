import { COMPANY, companyInfoLines } from "@/majungmul/company-info";

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!,
  );
}

const FOOTER_LINKS = [
  { href: "/notice", label: "공지사항" },
  { href: "/notice", label: "소통하기" },
  { href: "/partners", label: "제휴·총판 문의" },
  { href: "/terms", label: "이용약관" },
  { href: "/privacy", label: "개인정보처리방침" },
  { href: "/data-deletion", label: "사용자 데이터 삭제" },
] as const;

function companyLinesMarkup() {
  const lines = companyInfoLines();
  return lines
    .map((line, index) => {
      if (index === 2) {
        return `<div>${escapeHtml(line)} · <a href="${escapeHtml(COMPANY.businessCheckUrl)}" target="_blank" rel="noopener noreferrer">사업자정보 확인</a></div>`;
      }
      return `<div>${escapeHtml(line)}</div>`;
    })
    .join("");
}

/** Company block used at the bottom of the help screen. */
export function companyInfoMarkup() {
  return `<section class="mj-company-info" aria-label="사업자 정보">${companyLinesMarkup()}</section>`;
}

/** Shared by the plain-DOM landing page and React public pages. */
export function publicFooterMarkup() {
  const links = FOOTER_LINKS.map(({ href, label }) => {
    const privacy = href === "/privacy" ? ' class="mj-privacy-link"' : "";
    return `<a href="${escapeHtml(href)}"${privacy}>${escapeHtml(label)}</a>`;
  }).join("");
  return `<footer class="mj-public-footer">
    <div class="mj-public-footer-inner">
      <div class="mj-public-footer-brand">
        <a href="/?mode=landing" aria-label="마중물ON 첫 페이지"><img src="/brand/logo-horizontal.svg" alt="마중물ON" width="150" height="30"></a>
        <span>소상공인을 위한 AI 홍보 서비스</span>
      </div>
      <div class="mj-public-footer-body">
        <nav aria-label="서비스 안내 및 정책">${links}</nav>
        <details class="mj-public-footer-biz" open>
          <summary>사업자 정보</summary>
          <div class="mj-public-footer-lines">${companyLinesMarkup()}</div>
        </details>
        <p class="mj-public-footer-copy">© 2026 WiseIn Company. 모든 권리 보유.</p>
      </div>
    </div>
  </footer>`;
}
