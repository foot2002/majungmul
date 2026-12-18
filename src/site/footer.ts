import { KAKAO_CHANNEL_URL } from "@/guide/channels";
import { LEGAL_CONTACT, LEGAL_LINKS } from "./legal-info";

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!,
  );
}

/** Shared by the plain-DOM landing page and React public pages. */
export function publicFooterMarkup() {
  const links = [
    { href: "/guide", label: "사용법" },
    { href: "/guide/accounts", label: "채널 만들기" },
    { href: "/pricing", label: "요금제" },
    ...LEGAL_LINKS,
    { href: "/terms#refund", label: "환불정책" },
    ...(KAKAO_CHANNEL_URL ? [{ href: KAKAO_CHANNEL_URL, label: "고객센터 (카카오톡)" }] : []),
  ];
  return `<footer class="mj-public-footer">
    <div class="mj-public-footer-inner">
      <a href="/?mode=landing" aria-label="마중물ON 첫 페이지"><img src="/brand/logo-horizontal-dark.svg" alt="마중물ON" width="150" height="30"></a>
      <nav aria-label="서비스 안내 및 정책">${links.map(({ href, label }) => `<a href="${escapeHtml(href)}"${href === "/privacy" ? ' class="mj-privacy-link"' : ""}>${escapeHtml(label)}</a>`).join("")}</nav>
      <p>마중물ON · 소상공인을 위한 AI 홍보 콘텐츠 서비스</p>
      ${LEGAL_CONTACT.businessName ? `<p>운영: ${escapeHtml(LEGAL_CONTACT.businessName)}</p>` : ""}
      ${LEGAL_CONTACT.email ? `<p>문의: <a href="mailto:${escapeHtml(LEGAL_CONTACT.email)}">${escapeHtml(LEGAL_CONTACT.email)}</a></p>` : ""}
    </div>
  </footer>`;
}
