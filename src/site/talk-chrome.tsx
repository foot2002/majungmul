import type { MouseEvent, ReactNode } from "react";
import { v2Icon } from "@/majungmul/v2-icons";
import { PublicFooter, PublicHeader } from "./chrome";
import { helpQuery } from "./help-chrome";

export type TalkTab = "notice" | "faq" | "ask" | "partners";

const TABS: { id: TalkTab; href: string; label: string }[] = [
  { id: "notice", href: "/notice", label: "공지사항" },
  { id: "faq", href: "/help", label: "자주 묻는 질문" },
  { id: "ask", href: "/help/ask", label: "문의" },
  { id: "partners", href: "/partners", label: "제휴·총판" },
];

export function talkSearch(search: Record<string, unknown>) {
  return {
    from: search["from"] === "app" ? ("app" as const) : undefined,
    mode: search["mode"] === "guest" || search["mode"] === "example" ? search["mode"] : undefined,
  };
}

export function talkHref(path: string, fromApp: boolean, mode?: string, extra?: Record<string, string>) {
  return `${path}${helpQuery(fromApp, mode, extra)}`;
}

export function talkHomeHref(fromApp: boolean, mode?: string) {
  return talkHref("/notice", fromApp, mode);
}

export function backFromApp(mode?: string) {
  const pc = window.matchMedia("(min-width: 961px)").matches;
  if (pc) {
    const ref = document.referrer;
    if (ref && new URL(ref).origin === location.origin) {
      history.back();
      return;
    }
    const query = mode === "guest" || mode === "example" ? `?mode=${mode}` : "";
    location.assign(`/${query}`);
    return;
  }
  const query = new URLSearchParams({ view: "store" });
  if (mode === "guest" || mode === "example") query.set("mode", mode);
  location.assign(`/?${query.toString()}`);
}

function goTab(event: MouseEvent<HTMLAnchorElement>, href: string, replace: boolean) {
  if (!replace) return;
  event.preventDefault();
  location.replace(href);
}

export function TalkTabs({
  tab,
  fromApp,
  mode,
}: {
  tab: TalkTab;
  fromApp: boolean;
  mode?: string | undefined;
}) {
  return (
    <div className="mj-talk-tabs" role="tablist" aria-label="소통하기">
      {TABS.map((item) => {
        const href = talkHref(item.href, fromApp, mode);
        const on = item.id === tab;
        return (
          <a
            key={item.id}
            href={href}
            role="tab"
            aria-selected={on}
            className={on ? "is-on" : ""}
            onClick={(event) => goTab(event, href, fromApp)}
          >
            {item.label}
          </a>
        );
      })}
    </div>
  );
}

export function InquirySwitch({
  current,
  count,
  fromApp,
  mode,
}: {
  current: "ask" | "my";
  count: number;
  fromApp: boolean;
  mode?: string | undefined;
}) {
  const askHref = talkHref("/help/ask", fromApp, mode);
  const myHref = talkHref("/help/my", fromApp, mode);
  return (
    <div className="mj-talk-switch">
      <a href={askHref} className={current === "ask" ? "is-on" : ""} onClick={(event) => goTab(event, askHref, fromApp)}>
        새 문의
      </a>
      <a href={myHref} className={current === "my" ? "is-on" : ""} onClick={(event) => goTab(event, myHref, fromApp)}>
        {count > 0 ? `내 문의 ${count}` : "내 문의"}
      </a>
    </div>
  );
}

export function TalkShell({
  fromApp = false,
  mode,
  tab,
  hideTabs = false,
  detail = false,
  className,
  children,
}: {
  fromApp?: boolean;
  mode?: string | undefined;
  tab: TalkTab;
  hideTabs?: boolean;
  detail?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const noticeHref = talkHref("/notice", fromApp, mode);
  return (
    <div className={[fromApp ? "mj-help mj-help-app" : "mj-help", className].filter(Boolean).join(" ")}>
      {fromApp ? (
        <header className="mj-v2-top mj-help-appbar">
          {detail ? (
            <a className="mj-v2-icon" aria-label="뒤로" href={noticeHref} dangerouslySetInnerHTML={{ __html: v2Icon("back", 22) }} />
          ) : (
            <button type="button" className="mj-v2-icon" aria-label="뒤로" onClick={() => backFromApp(mode)} dangerouslySetInnerHTML={{ __html: v2Icon("back", 22) }} />
          )}
          <h1>{detail ? "공지사항" : "소통하기"}</h1>
          <span className="mj-v2-icon" aria-hidden="true" />
        </header>
      ) : (
        <PublicHeader current="talk" />
      )}
      {fromApp || detail ? null : (
        <div className="mj-talk-head">
          <h1>소통하기</h1>
        </div>
      )}
      {hideTabs ? null : <TalkTabs tab={tab} fromApp={fromApp} mode={mode} />}
      {children}
      {fromApp ? null : <PublicFooter />}
    </div>
  );
}
