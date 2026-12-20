import { KAKAO_CHANNEL_URL } from "@/guide/channels";

export type HeaderCurrent = "home" | "guide" | "accounts" | "pricing" | "billing" | "talk";

const NAV = [
  { id: "guide" as const, href: "/guide", label: "사용법" },
  { id: "accounts" as const, href: "/guide/accounts", label: "채널 만들기" },
  { id: "pricing" as const, href: "/pricing", label: "요금제" },
];

function currentOn(current: HeaderCurrent, id: (typeof NAV)[number]["id"]) {
  if (id === "pricing") return current === "pricing" || current === "billing";
  return current === id;
}

function link(current: HeaderCurrent, item: (typeof NAV)[number], className: string) {
  const on = currentOn(current, item.id);
  return `<a class="${className}${on ? " is-current" : ""}" href="${item.href}"${on ? ' aria-current="page"' : ""}>${item.label}</a>`;
}

export function publicHeaderMarkup(options: {
  current: HeaderCurrent;
  signedIn?: boolean;
  shopAction?: "link" | "enter";
}) {
  const signedIn = Boolean(options.signedIn);
  const talkOn = options.current === "talk";
  const shop =
    options.shopAction === "enter"
      ? `<button type="button" class="mj-site-start" data-act="ldStart">내 가게로</button>`
      : `<a class="mj-site-start" href="/">내 가게로</a>`;
  const actions = signedIn
    ? shop
    : `<a class="mj-site-login" href="/?view=login">로그인</a><a class="mj-site-start" href="/?mode=guest">무료로 시작</a>`;
  const talkLink = `<a class="mj-site-link${talkOn ? " is-current" : ""}" href="/notice"${talkOn ? ' aria-current="page"' : ""}>소통하기</a>`;
  const drawerTalk = `<a class="mj-site-drawer-link${talkOn ? " is-current" : ""}" href="/notice"${talkOn ? ' aria-current="page"' : ""}>소통하기</a>`;
  const drawerActions = signedIn
    ? `<a class="mj-site-start mj-site-drawer-start" href="/">내 가게로</a>`
    : `<a class="mj-site-start mj-site-drawer-start" href="/?mode=guest">무료로 시작</a><a class="mj-site-drawer-login" href="/?view=login">로그인</a>`;
  const drawer = [
    ...NAV.map((item) => link(options.current, item, "mj-site-drawer-link")),
    drawerTalk,
    drawerActions,
    KAKAO_CHANNEL_URL ? `<a class="mj-site-drawer-link" href="${KAKAO_CHANNEL_URL}">카카오톡 상담</a>` : "",
  ].join("");
  return `<header class="mj-site-header" style="position:sticky;top:0;z-index:50;background:rgba(255,255,255,.96);padding-top:env(safe-area-inset-top)">
    <div class="mj-site-bar">
      <a class="mj-site-logo" href="/" aria-label="마중물ON 첫 페이지"><img src="/brand/logo-horizontal.svg" alt="마중물ON" width="148" height="38"></a>
      <nav class="mj-site-nav" aria-label="사이트 메뉴">${NAV.map((item) => link(options.current, item, "mj-site-link")).join("")}${talkLink}</nav>
      <div class="mj-site-actions">
        ${link(options.current, NAV[0]!, "mj-site-link mj-site-mobile-guide")}
        ${actions}
        <button type="button" class="mj-site-menu-btn" aria-expanded="false" aria-controls="mj-site-menu" aria-label="메뉴">≡</button>
      </div>
    </div>
    <div id="mj-site-menu" class="mj-site-drawer" hidden>${drawer}</div>
  </header>`;
}

let installed = false;

function setMenu(header: Element, open: boolean) {
  const button = header.querySelector(".mj-site-menu-btn");
  const menu = header.querySelector(".mj-site-drawer");
  button?.setAttribute("aria-expanded", open ? "true" : "false");
  if (button) button.textContent = open ? "×" : "≡";
  if (menu instanceof HTMLElement) menu.hidden = !open;
  document.body.classList.toggle("mj-site-lock", open);
}

export function installPublicHeader() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const header = () => document.querySelector(".mj-site-header");
  const markScrolled = () => {
    const scrolled = window.scrollY > 0;
    header()?.classList.toggle("is-scrolled", scrolled);
    document.querySelector(".app-top")?.classList.toggle("is-scrolled", scrolled);
  };
  document.addEventListener("click", (event) => {
    const bar = header();
    const target = event.target instanceof Element ? event.target : null;
    if (!bar || !target) return;
    if (target.closest(".mj-site-menu-btn")) {
      setMenu(bar, bar.querySelector(".mj-site-menu-btn")?.getAttribute("aria-expanded") !== "true");
      return;
    }
    if (target.closest(".mj-site-drawer a")) {
      setMenu(bar, false);
      return;
    }
    if (!bar.contains(target)) setMenu(bar, false);
  });
  document.addEventListener("keydown", (event) => {
    const bar = header();
    if (!bar) return;
    if (event.key === "Escape") setMenu(bar, false);
  });
  window.addEventListener("scroll", markScrolled, { passive: true });
  markScrolled();
}
