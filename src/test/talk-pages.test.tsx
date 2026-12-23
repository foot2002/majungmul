import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HelpPage } from "@/site/help-page";
import { HelpAskPage } from "@/site/help-ask-page";
import { HelpMyPage } from "@/site/help-my-page";
import { NoticeDetailPage, NoticeListPage } from "@/site/notice-pages";
import { PartnersPage } from "@/site/partners-page";

function html(node: ReactNode) {
  return renderToStaticMarkup(createElement(() => node));
}

describe("talk pages", () => {
  it("opens the talk tabs on notice, faq, inquiry, and partners", () => {
    const notice = html(<NoticeListPage />);
    expect(notice).toContain("소통하기");
    expect(notice).toContain('role="tablist"');
    expect(notice).toContain('href="/notice"');
    expect(notice).toContain('href="/help"');
    expect(notice).toContain('href="/help/ask"');
    expect(notice).toContain('href="/partners"');
    expect(notice).toContain('aria-selected="true"');
    expect(notice).not.toContain("소통하기 ▾");
    expect(notice).not.toContain("전체 보기");

    const faq = html(<HelpPage />);
    expect(faq).toContain("자주 묻는 질문");
    expect(faq).toContain("더 궁금하면");
    expect(faq).toContain("문의 남기기");
    expect(faq).not.toContain("전체 보기");

    const ask = html(<HelpAskPage />);
    expect(ask).toContain("새 문의");
    expect(ask).toContain("내 문의");
    expect(ask.indexOf("mj-ask-main")).toBeLessThan(ask.indexOf("mj-ask-foot"));
    expect(ask.indexOf("mj-ask-foot")).toBeLessThan(ask.lastIndexOf("</main>"));
    expect(readFileSync(path.resolve("src/styles.css"), "utf8")).toContain("@media (min-width:768px)");
    expect(readFileSync(path.resolve("src/styles.css"), "utf8")).toContain(".mj-ask-foot{position:static");

    const partners = html(<PartnersPage />);
    expect(partners).toContain('type="tel"');
    expect(partners).toContain('inputMode="tel"');
    expect(partners).toContain('autoComplete="tel"');
    expect(partners).toContain('type="email"');
    expect(partners).toContain('autoComplete="email"');
    expect(partners).toContain('inputMode="numeric"');
    expect(partners).toContain('href="/privacy"');
    expect(partners).toContain('target="_blank"');
    expect(partners).toContain("보기");
  });

  it("keeps app talk tabs on from=app and hides the public chrome", () => {
    const app = html(<NoticeListPage fromApp mode="guest" />);
    expect(app).toContain("소통하기");
    expect(app).toContain('href="/help?from=app&amp;mode=guest"');
    expect(app).not.toContain("mj-site-header");
    expect(app).not.toContain("mj-public-footer");
    const detail = html(<NoticeDetailPage id="n1" fromApp />);
    expect(detail).toContain("공지사항");
    expect(detail).toContain('role="tablist"');
    expect(detail).toContain("전체");
    expect(detail).toContain("업데이트");
    expect(detail).toContain("점검");
    const my = html(<HelpMyPage fromApp />);
    expect(my).toContain("내 문의");
  });
});
