import { useEffect, useMemo, useState } from "react";
import { COMPANY } from "@/majungmul/company-info";
import { HELP_FAQ_CHIPS, helpFaqFor } from "@/majungmul/help-faq";
import { v2Icon } from "@/majungmul/v2-icons";
import { PublicFooter, PublicHeader } from "./chrome";
import { companyInfoMarkup } from "./footer";
import { helpQuery } from "./help-chrome";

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

export function HelpPage({ fromApp = false, mode }: { fromApp?: boolean; mode?: string | undefined }) {
  const [chip, setChip] = useState<(typeof HELP_FAQ_CHIPS)[number]>("자주 묻는");
  const [mine, setMine] = useState("");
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
  }, []);
  return (
    <div className={fromApp ? "mj-help mj-help-app" : "mj-help"}>
      {fromApp ? (
        <header className="mj-v2-top mj-help-appbar">
          <button type="button" className="mj-v2-icon" aria-label="뒤로" onClick={() => backFromApp(mode)} dangerouslySetInnerHTML={{ __html: v2Icon("back", 22) }} />
          <h1>고객센터</h1>
          <span className="mj-v2-icon" aria-hidden="true" />
        </header>
      ) : (
        <PublicHeader current="home" />
      )}
      <main className="mj-help-main">
        {fromApp ? null : <h1>고객센터</h1>}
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
        <section className="mj-help-faq" aria-labelledby="help-faq-h">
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
        {fromApp ? <div dangerouslySetInnerHTML={{ __html: companyInfoMarkup() }} /> : null}
      </main>
      {fromApp ? null : <PublicFooter />}
    </div>
  );
}
