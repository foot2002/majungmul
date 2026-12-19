import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PricingPage, ManagePage } from "../billing/screens";
import { GUIDE_CHANNELS } from "../guide/channels";
import { AccountsPage, ChannelGuide, GuidePage } from "../guide/screens";
import { installPublicHeader, publicHeaderMarkup } from "../site/header";

function html(node: ReactNode) {
  return renderToStaticMarkup(createElement(() => node));
}

function mount(markup: string) {
  document.body.innerHTML = markup;
  document.body.className = "";
  return document.querySelector("header")!;
}

function expectNav(root: ParentNode, current: string | null) {
  const nav = root.querySelector('nav[aria-label="사이트 메뉴"]')!;
  const links = [...nav.querySelectorAll(":scope > a")].map((anchor) => [anchor.textContent, anchor.getAttribute("href"), anchor.getAttribute("aria-current")]);
  expect(links).toEqual([
    ["사용법", "/guide", current === "사용법" ? "page" : null],
    ["채널 만들기", "/guide/accounts", current === "채널 만들기" ? "page" : null],
    ["요금제", "/pricing", current === "요금제" ? "page" : null],
  ]);
  expect(nav.querySelector(".mj-site-talk-btn")?.textContent).toBe("소통하기 ▾");
}

describe("site header", () => {
  it("marks the current item on the public pages", () => {
    const pages: Array<[string, string | null]> = [
      [publicHeaderMarkup({ current: "home" }), null],
      [html(<PricingPage />), "요금제"],
      [html(<ManagePage />), "요금제"],
      [html(<GuidePage />), "사용법"],
      [html(<AccountsPage />), "채널 만들기"],
      [html(<ChannelGuide channel={GUIDE_CHANNELS[2]!} />), "채널 만들기"],
    ];
    for (const [markup, current] of pages) {
      mount(markup);
      expectNav(document, current);
      const header = document.querySelector("header")!;
      expect(header.classList.contains("mj-site-header")).toBe(true);
      expect(header.style.position).toBe("sticky");
      expect(header.style.top).toBe("0px");
      expect(header.style.zIndex).toBe("50");
    }
  });

  it("opens and closes the mobile menu with escape, an outside click, and navigation", () => {
    expect(readFileSync(path.resolve("src/site/header.ts"), "utf8")).toContain("passive: true");
    mount(publicHeaderMarkup({ current: "guide" }));
    installPublicHeader();
    const button = document.querySelector<HTMLButtonElement>(".mj-site-menu-btn")!;
    const menu = document.querySelector<HTMLElement>(".mj-site-drawer")!;
    button.click();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(menu.hidden).toBe(false);
    expect(menu.querySelectorAll("a").length).toBeGreaterThanOrEqual(4);
    menu.querySelectorAll("a").forEach((link) => expect(link.getBoundingClientRect).toBeTypeOf("function"));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(menu.hidden).toBe(true);
    button.click();
    document.body.insertAdjacentHTML("beforeend", '<button type="button" id="outside">밖</button>');
    document.getElementById("outside")!.click();
    expect(menu.hidden).toBe(true);
    button.click();
    const link = menu.querySelector("a")!;
    link.addEventListener("click", (event) => event.preventDefault());
    link.click();
    expect(menu.hidden).toBe(true);
    expect(document.body.classList.contains("mj-site-lock")).toBe(false);
  });

  it("lists all six channel guides and keeps the row from wrapping", () => {
    mount(html(<ChannelGuide channel={GUIDE_CHANNELS.find((channel) => channel.slug === "instagram")!} />));
    const row = document.querySelector(".mj-channel-row")!;
    const links = [...row.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"));
    expect(links).toEqual([
      "/guide/accounts/naver-blog",
      "/guide/accounts/smartplace",
      "/guide/accounts/instagram",
      "/guide/accounts/threads",
      "/guide/accounts/facebook",
      "/guide/accounts/youtube",
    ]);
    expect(row.querySelector('[aria-current="page"]')?.textContent).toBe("인스타그램");
    expect(document.body.textContent).toContain("‹ 채널 만들기");
    expect(readFileSync(path.resolve("src/styles.css"), "utf8")).toContain(".mj-channel-row{display:flex;gap:8px;overflow-x:auto;flex-wrap:nowrap");
    expect(readFileSync(path.resolve("src/styles.css"), "utf8")).toContain("scroll-padding-top:72px");
  });

  it("adds the guide links to the common footer and the signed-in shop button", () => {
    mount(html(<GuidePage />));
    const footer = document.querySelector("footer nav")!;
    expect(footer.querySelector('a[href="/notice"]')?.textContent).toBe("공지사항");
    expect(footer.querySelector('a[href="/help"]')?.textContent).toBe("소통하기");
    expect(footer.querySelector('a[href="/partners"]')?.textContent).toBe("제휴·총판 문의");
    expect(footer.querySelector('a[href="/privacy"]')?.textContent).toBe("개인정보처리방침");
    mount(publicHeaderMarkup({ current: "home", signedIn: true }));
    expect(document.body.textContent).toContain("내 가게로");
    expect(document.body.textContent).not.toContain("무료로 시작");
    expect(document.querySelector('a[href="/?view=login"]')).toBeNull();
  });

  it("sends logged-out visitors to free use and keeps signup on the guest screen", () => {
    mount(publicHeaderMarkup({ current: "home" }));
    expect(document.querySelector('a.mj-site-start')?.textContent).toBe("무료로 시작");
    expect(document.querySelector('a.mj-site-start')?.getAttribute("href")).toBe("/?mode=guest");
    expect(document.querySelector('a.mj-site-login')?.getAttribute("href")).toBe("/?view=login");
    mount(html(<PricingPage />));
    const freeStart = [...document.querySelectorAll("a")].find((anchor) => anchor.textContent === "무료로 시작");
    expect(freeStart?.getAttribute("href")).toBe("/?mode=guest");
    mount(publicHeaderMarkup({ current: "pricing", signedIn: true }));
    expect(document.querySelector(".mj-site-actions")?.textContent).toContain("내 가게로");
    expect(document.querySelector(".mj-site-actions")?.textContent).not.toContain("무료로 시작");
  });

  it("opens the talk menu with the five support links", () => {
    mount(publicHeaderMarkup({ current: "talk" }));
    installPublicHeader();
    const button = document.querySelector<HTMLButtonElement>(".mj-site-talk-btn")!;
    expect(button.getAttribute("aria-haspopup")).toBe("true");
    expect(button.classList.contains("is-current")).toBe(true);
    button.click();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    const menu = document.querySelector<HTMLElement>(".mj-site-talk-menu")!;
    expect(menu.hidden).toBe(false);
    expect([...menu.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"))).toEqual([
      "/notice",
      "/help#faq",
      "/help/ask",
      "/help/my",
      "/partners",
    ]);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(menu.hidden).toBe(true);
    const drawer = document.querySelector(".mj-site-drawer")!;
    expect(drawer.textContent).toContain("소통하기");
    expect(drawer.querySelector('a[href="/?mode=guest"]')?.textContent).toBe("무료로 시작");
  });
});
