import { useEffect, useMemo, useState } from "react";
import { COMPANY } from "@/majungmul/company-info";
import { HELP_FAQ_CHIPS, helpFaqFor, type HelpFaq } from "@/majungmul/help-faq";
import { v2Icon } from "@/majungmul/v2-icons";
import { companyInfoMarkup } from "./footer";
import { TalkShell, talkHref } from "./talk-chrome";

function Icon({ name }: { name: string }) {
  return <span className="mj-help-icon" dangerouslySetInnerHTML={{ __html: v2Icon(name, 22) }} />;
}

export function HelpPage({ fromApp = false, mode }: { fromApp?: boolean; mode?: string | undefined }) {
  const [chip, setChip] = useState<(typeof HELP_FAQ_CHIPS)[number]>("자주 묻는");
  const [rows, setRows] = useState<HelpFaq[]>([]);
  const items = useMemo(() => helpFaqFor(chip, rows), [chip, rows]);
  const hours = COMPANY.supportHours.trim();
  const askHref = talkHref("/help/ask", fromApp, mode);
  useEffect(() => {
    let alive = true;
    fetch("/api/faqs")
      .then((res) => res.json())
      .then((data: { ok?: boolean; faqs?: HelpFaq[] }) => {
        if (alive && data.ok) setRows(data.faqs || []);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return (
    <TalkShell fromApp={fromApp} mode={mode} tab="faq">
      <main className="mj-help-main">
        <div className="mj-help-chips" role="group" aria-label="질문 분류">
          {HELP_FAQ_CHIPS.map((label) => (
            <button
              key={label}
              type="button"
              aria-pressed={chip === label}
              className={chip === label ? "is-on" : ""}
              onClick={() => setChip(label)}
            >
              {label}
            </button>
          ))}
        </div>
        <section className="mj-help-list">
          {items.map((item) => (
            <details key={item.id}>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </section>
        <section className="mj-help-card">
          <h2>더 궁금하면</h2>
          <a className="mj-help-row" href={askHref}>
            <Icon name="pencil" />
            <span>
              <b>문의 남기기</b>
              <span>답은 이메일과 ‘내 문의’로 드려요</span>
            </span>
          </a>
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
    </TalkShell>
  );
}
