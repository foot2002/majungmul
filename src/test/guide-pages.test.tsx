import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CLIP_HEIGHT, CLIP_WIDTH, GUIDE_CHANNELS, guideChannel } from "../guide/channels";
import { AccountsPage, ChannelGuide, GuidePage } from "../guide/screens";

const publicRoot = path.resolve("public");
const origin = "http://127.0.0.1:5180";
const guidePaths = [
  "/guide",
  "/guide/",
  "/guide/accounts",
  "/guide/accounts/",
  ...GUIDE_CHANNELS.map((channel) => `/guide/accounts/${channel.slug}`),
];

function html(node: ReactNode) {
  return renderToStaticMarkup(createElement(() => node));
}

function hrefs(markup: string) {
  document.body.innerHTML = markup;
  return [...document.querySelectorAll("a")]
    .map((anchor) => anchor.getAttribute("href") || "")
    .filter((href) => href.startsWith("/"));
}

function routeExists(href: string) {
  const pathname = new URL(href, origin).pathname;
  if (["/", "/guide", "/guide/", "/pricing", "/billing", "/guide/accounts", "/guide/accounts/", "/privacy", "/terms", "/data-deletion", "/help", "/help/ask", "/help/my", "/notice", "/partners"].includes(pathname)) return true;
  if (/^\/notice\/[^/]+\/?$/.test(pathname)) return true;
  const slug = pathname.match(/^\/guide\/accounts\/([^/]+)\/?$/)?.[1];
  return Boolean(slug && guideChannel(decodeURIComponent(slug)));
}

describe("guide pages", () => {
  it("가이드 페이지의 영상 img가 화면에 들어오면 크기가 0이 아니다", () => {
    document.body.innerHTML = html(<GuidePage />);
    const images = [...document.querySelectorAll("img")].filter((img) => img.getAttribute("src")?.includes("/guide/clips/howto-"));
    expect(images).toHaveLength(5);
    for (const img of images) {
      const picture = img.parentElement as HTMLElement;
      expect(picture.tagName).toBe("PICTURE");
      expect(picture.style.display).toBe("block");
      expect(picture.style.width).toBe("100%");
      expect(picture.style.maxWidth).toBe("280px");
      expect(img.getAttribute("loading")).toBe("lazy");
      const reservedWidth = Math.min(Number(img.getAttribute("width")), 280);
      const reservedHeight = Math.round((Number(img.getAttribute("height")) * reservedWidth) / Number(img.getAttribute("width")));
      expect(reservedWidth).toBe(280);
      expect(reservedHeight).toBe(Math.round((CLIP_HEIGHT * 280) / CLIP_WIDTH));
      expect(reservedWidth).toBeGreaterThan(0);
      expect(reservedHeight).toBeGreaterThan(0);
    }
  });

  it("keeps channel connection rows at their original 316px width", () => {
    document.body.innerHTML = html(<ChannelGuide channel={GUIDE_CHANNELS[2]!} />);
    const row = document.querySelector<HTMLImageElement>('img[src="/guide/img/row-insta.png"]');
    expect(row?.style.maxWidth).toBe("316px");
    expect(Number(row?.getAttribute("width"))).toBeLessThanOrEqual(316);
  });

  it("hides the kakao footer link while the channel url is empty", () => {
    expect(html(<GuidePage />)).not.toContain("고객센터 (카카오톡)");
    expect(html(<AccountsPage />)).not.toContain("카카오톡");
  });

  it("points every internal guide link at a real route", () => {
    const pages = [html(<GuidePage />), html(<AccountsPage />), ...GUIDE_CHANNELS.map((channel) => html(<ChannelGuide channel={channel} />))];
    const links = pages.flatMap(hrefs);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(routeExists(link), link).toBe(true);
  });

  it("has every guide image and clip used by the pages", () => {
    const used = new Set<string>(["/guide/img/still-connect.png"]);
    for (const channel of GUIDE_CHANNELS) {
      used.add(channel.rowImage);
      used.add(`/guide/clips/${channel.clip}.webp`);
      used.add(`/guide/clips/${channel.clip}-poster.png`);
      if (channel.extra) {
        used.add(`/guide/clips/${channel.extra.clip}.webp`);
        used.add(`/guide/clips/${channel.extra.clip}-poster.png`);
      }
    }
    for (const file of ["howto-1-photo", "howto-2-edit", "howto-3-shorts", "howto-4-publish", "howto-5-status"]) {
      used.add(`/guide/clips/${file}.webp`);
      used.add(`/guide/clips/${file}-poster.png`);
    }
    for (const file of used) {
      expect(existsSync(path.join(publicRoot, file.slice(1))), file).toBe(true);
    }
  });

  it("registers the guide routes and treats an unknown channel as missing", () => {
    const tree = readFileSync(path.resolve("src/routeTree.gen.ts"), "utf8");
    for (const page of ["/guide", "/guide/", "/guide/accounts", "/guide/accounts/", "/guide/accounts/$channel"]) {
      expect(tree).toContain(`fullPath: '${page}'`);
    }
    for (const page of guidePaths) {
      const slug = page.match(/^\/guide\/accounts\/([^/]+)$/)?.[1];
      if (slug) expect(guideChannel(slug), page).toBeTruthy();
    }
    expect(guideChannel("없는채널")).toBeUndefined();
    expect(readFileSync(path.resolve("src/routes/guide.accounts.$channel.tsx"), "utf8")).toContain("throw notFound()");
  });
});
