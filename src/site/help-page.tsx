import { useEffect, useMemo, useState } from "react";
import { COMPANY } from "@/majungmul/company-info";
import { HELP_FAQ_CHIPS, helpFaqFor } from "@/majungmul/help-faq";
import { v2Icon } from "@/majungmul/v2-icons";
import { PublicFooter, PublicHeader } from "./chrome";
import { companyInfoMarkup } from "./footer";
import { helpQuery } from "./help-chrome";

type NoticeRow = { id: string; category: string; categoryLabel: string; title: string; publishedAt: string | null };

function Icon({ name }: { name: string }) {
  return <span className="mj-help-icon" dangerouslySetInnerHTML={{ __html: v2Icon(name, 22) }} />;
}

function backFromApp(mode?: string) {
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

function dayLabel(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
}

export function HelpPage({ fromApp = false, mode }: { fromApp?: boolean; mode?: string | undefined }) {
  const [chip, setChip] = useState<(typeof HELP_FAQ_CHIPS)[number]>("자주 묻는");
  const [mine, setMine] = useState("");
  const [notices, setNotices] = useState<NoticeRow[]>([]);
  const items = useMemo(() => helpFaqFor(chip), [chip]);
  const hours = COMPANY.supportHours.trim();
  const askHref = `/help/ask${helpQuery(fromApp, mode)}`;
  const myHref = `/help/my${helpQuery(fromApp, mode)}`;
  useEffect(() => {
    fetch("/api/support/inquiries", { credentials: "include" })
      .then((res) => res.json())
      .then((data: { inquiries?: { status: string }[] }) => {
        const rows = data.inquiries || [];
        const answered = rows.filter((row) => row.status === "answered").length;
        const received = rows.filter((row) => row.status !== "answered").length;
        if (rows.length) setMine(`답변 완료 ${answered} · 접수됨 ${received}`);
      })
      .catch(() => undefined);
    fetch("/api/notices", { credentials: "include" })
      .then((res) => res.json())
      .then((data: { notices?: NoticeRow[] }) => setNotices((data.notices || []).slice(0, 2)))
      .catch(() => undefined);
    if (location.hash === "#faq") document.getElementById("faq")?.scrollIntoView();
  }, []);
  return (
    <div className={fromApp ? "mj-help mj-help-app" : "mj-help"}>
      {fromApp ? (
        <header className="mj-v2-top mj-help-appbar">
          <button type="button" className="mj-v2-icon" aria-label="뒤로" onClick={() => backFromApp(mode)} dangerouslySetInnerHTML={{ __html: v2Icon("back", 22) }} />
          <h1>소통하기</h1>
          <span className="mj-v2-icon" aria-hidden="true" />
        </header>
      ) : (
        <PublicHeader current="talk" />
      )}
      <main className="mj-help-main">
        {fromApp ? null : <h1>소통하기</h1>}
        <section className="mj-help-card">
          <a className="mj-help-row" href={askHref}>
            <Icon name="pencil" />
            <span>
              <b>문의 남기기</b>
              <span>답은 이메일과 내 문의에 남겨요</span>
            </span>
          </a>
          <a className="mj-help-row" href={myHref}>
            <Icon name="msg" />
            <span>
              <b>내 문의</b>
              <span>{mine || "보낸 문의와 답을 볼 수 있어요"}</span>
            </span>
          </a>
        </section>
        <section className="mj-help-card mj-help-notices">
          <div className="mj-help-sec">
            <h2>공지사항</h2>
            <a href="/notice">전체 보기</a>
          </div>
          {notices.length ? (
            notices.map((item) => (
              <a key={item.id} className="mj-help-row" href={`/notice/${item.id}`}>
                <em className={`mj-badge${item.category === "maintenance" ? " is-new" : item.category === "update" ? " is-done" : ""}`}>{item.categoryLabel}</em>
                <span>
                  <b>{item.title}</b>
                  <span>
                    {item.categoryLabel} · {dayLabel(item.publishedAt)}
                  </span>
                </span>
              </a>
            ))
          ) : (
            <p className="mj-my-empty">아직 올라온 공지가 없어요.</p>
          )}
        </section>
        <section className="mj-help-faq" id="faq" aria-labelledby="help-faq-h">
          <h2 id="help-faq-h">자주 묻는 질문</h2>
          <div className="mj-help-chips" role="tablist" aria-label="질문 분류">
            {HELP_FAQ_CHIPS.map((label) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={chip === label}
                className={chip === label ? "is-on" : ""}
                onClick={() => setChip(label)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mj-help-list">
            {items.map((item) => (
              <details key={item.id}>
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="mj-help-card">
          <a className="mj-help-row" href="/partners">
            <Icon name="store" />
            <span>
              <b>제휴·총판 문의</b>
              <span>프랜차이즈 · 총판·대리점 · 대행사 · 단체</span>
            </span>
          </a>
        </section>
        <section className="mj-help-card">
          <a className="mj-help-row" href={`tel:${COMPANY.phone.replace(/-/g, "")}`}>
            <Icon name="phone" />
            <span>
              <b>전화로 물어보기</b>
              <span>
                {COMPANY.phone}
                {hours ? ` · ${hours}` : ""}
              </span>
            </span>
          </a>
          <a className="mj-help-row" href={`mailto:${COMPANY.email}`}>
            <Icon name="mail" />
            <span>
              <b>이메일로 물어보기</b>
              <span>{COMPANY.email}</span>
            </span>
          </a>
        </section>
        {fromApp ? <div dangerouslySetInnerHTML={{ __html: companyInfoMarkup() }} /> : null}
      </main>
      {fromApp ? null : <PublicFooter />}
    </div>
  );
}
