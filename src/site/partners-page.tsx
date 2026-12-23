import { useState } from "react";
import { PARTNER_TYPES } from "@/majungmul/partner-labels";
import { v2Icon } from "@/majungmul/v2-icons";
import { TalkShell } from "./talk-chrome";

const KINDS = [
  { icon: "store", title: "프랜차이즈 본사", detail: "가맹점 사장님들께 함께 소개" },
  { icon: "user", title: "지역 총판·대리점", detail: "우리 지역 사장님께 소개" },
  { icon: "chart", title: "마케팅 대행사", detail: "고객 가게 홍보에 함께 활용" },
  { icon: "book", title: "소상공인 단체·지자체", detail: "교육과 단체 이용" },
];

export function PartnersPage({ fromApp = false, mode }: { fromApp?: boolean; mode?: string | undefined }) {
  const [type, setType] = useState("dealer");
  const [company, setCompany] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [region, setRegion] = useState("");
  const [storeCount, setStoreCount] = useState("");
  const [body, setBody] = useState("");
  const [consent, setConsent] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/partners", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ company, contactName, phone, email, type, region, storeCount, body, consent, honeypot }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "문의를 보내지 못했어요.");
        return;
      }
      setDone("보냈어요. 담당자가 연락드릴게요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <TalkShell fromApp={fromApp} mode={mode} tab="partners">
      <main className="mj-help-main">
      <section className="mj-partner-hero">
        <em>제휴·총판</em>
        <h2>
          우리 지역 사장님께
          <br />
          마중물ON을 소개해 주세요
        </h2>
        <p>프랜차이즈, 총판·대리점, 대행사와 함께 일해요. 남겨 주시면 담당자가 연락드려요.</p>
      </section>
        <section className="mj-help-card">
          <h2>이런 곳과 함께해요</h2>
          {KINDS.map((item) => (
            <div key={item.title} className="mj-help-row">
              <span className="mj-help-icon" dangerouslySetInnerHTML={{ __html: v2Icon(item.icon, 22) }} />
              <span>
                <b>{item.title}</b>
                <span>{item.detail}</span>
              </span>
            </div>
          ))}
        </section>
        <section className="mj-help-card mj-partner-points">
          <h2>함께하면</h2>
          <p>✓ 매장 수에 맞춘 요금 상담</p>
          <p>✓ 사장님 교육 자료와 사용법 안내</p>
          <p>✓ 운영·정산 방식은 만나서 함께 정해요</p>
        </section>
        <section className="mj-help-card mj-partner-form">
          <h2>문의 남기기</h2>
          <label>
            회사·단체 이름 <span>필수</span>
            <input value={company} onChange={(event) => setCompany(event.target.value)} placeholder="예) 온기커피 본사" />
          </label>
          <label>
            담당자 <span>필수</span>
            <input value={contactName} onChange={(event) => setContactName(event.target.value)} placeholder="이름" />
          </label>
          <label>
            연락처 <span>필수</span>
            <input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="010-0000-0000" />
          </label>
          <label>
            이메일
            <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="partner@company.com" />
          </label>
          <div>
            <b>
              유형 <span>필수</span>
            </b>
            <div className="mj-help-chips">
              {PARTNER_TYPES.map((item) => (
                <button key={item.id} type="button" className={type === item.id ? "is-on" : ""} onClick={() => setType(item.id)}>
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="mj-partner-split">
            <label>
              지역
              <input value={region} onChange={(event) => setRegion(event.target.value)} placeholder="예) 서울 강남" />
            </label>
            <label>
              예상 매장 수
              <input inputMode="numeric" value={storeCount} onChange={(event) => setStoreCount(event.target.value)} placeholder="0" />
            </label>
          </div>
          <label>
            내용
            <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="하고 싶은 일을 편하게 적어 주세요" />
          </label>
          <label className="mj-ask-consent">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>
              <b>필수</b> 개인정보 수집·이용 동의 (담당자 연락처, 답변 후 1년 보관)
            </span>
            <a href="/privacy" target="_blank" rel="noopener noreferrer">
              보기
            </a>
          </label>
          <label className="mj-ask-hp" aria-hidden="true">
            웹사이트
            <input tabIndex={-1} autoComplete="off" value={honeypot} onChange={(event) => setHoneypot(event.target.value)} />
          </label>
          {error ? <p className="mj-ask-error">{error}</p> : null}
          {done ? <p>{done}</p> : null}
          <button type="button" className="mj-partner-send" disabled={busy} onClick={() => void submit()}>
            제휴 문의 보내기
          </button>
        </section>
      </main>
    </TalkShell>
  );
}
