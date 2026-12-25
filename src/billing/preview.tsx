import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { PLANS, won } from "@/billing/plans";
import { PublicFooter, PublicHeader } from "@/site/chrome";
import { usePublicV2 } from "@/site/ui-v2";

const font = "'Noto Sans KR', sans-serif";
const check = (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }}>
    <path d="M4.5 10.5l3.5 3.5 7.5-8" fill="none" stroke="#0B6E8A" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const back = (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M15 5l-7 7 7 7" fill="none" stroke="#16181D" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

type PlanCode = "basic" | "pro";
type PayKind = "once" | "auto";
type Step = "pricing" | "choose" | "checkout" | "success" | "manage";

const STEPS: { id: Step; label: string }[] = [
  { id: "pricing", label: "요금제" },
  { id: "choose", label: "결제 방법" },
  { id: "checkout", label: "결제하기" },
  { id: "success", label: "결제 완료" },
  { id: "manage", label: "요금제 관리" },
];

function money(amount: number) {
  return won(amount);
}

function periodEndLabel() {
  const end = new Date();
  end.setMonth(end.getMonth() + 1);
  return `${end.getFullYear()}년 ${end.getMonth() + 1}월 ${end.getDate()}일`;
}

function frame(node: ReactNode, tall = 844) {
  return (
    <div style={{ background: "#E9ECEF", minHeight: "100vh" }}>
      <div style={{ width: "min(390px, 100%)", margin: "24px auto", boxShadow: "0 8px 30px rgba(0,0,0,.12)", borderRadius: 28, overflow: "hidden" }}>
        <div style={{ width: "100%", minHeight: tall, boxSizing: "border-box", background: "#F7F8FA", fontFamily: font, color: "#16181D", letterSpacing: "-0.01em", display: "flex", flexDirection: "column" }}>
          {node}
        </div>
      </div>
    </div>
  );
}

const btn = (filled: boolean): CSSProperties => ({
  display: "block",
  width: "100%",
  textAlign: "center",
  background: filled ? "#0B6E8A" : "transparent",
  color: filled ? "#FFFFFF" : "#0B6E8A",
  border: filled ? 0 : "1.5px solid #0B6E8A",
  fontWeight: 700,
  fontSize: 16,
  borderRadius: 14,
  padding: filled ? 15 : 14,
  cursor: "pointer",
});

export function BillingPreviewPage() {
  usePublicV2();
  const [step, setStep] = useState<Step>("pricing");
  const [plan, setPlan] = useState<PlanCode>("basic");
  const [kind, setKind] = useState<PayKind>("once");
  const spec = PLANS[plan];
  const until = useMemo(() => periodEndLabel(), []);

  function openPlan(next: PlanCode, nextKind?: PayKind) {
    setPlan(next);
    if (nextKind) {
      setKind(nextKind);
      setStep("checkout");
      return;
    }
    setStep("choose");
  }

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: "#F7F8FA", fontFamily: font, color: "#16181D" }}>
      <PublicHeader current="pricing" />
      <div style={{ background: "#FFF6DB", borderBottom: "1px solid #F2D27A", padding: "12px 20px", textAlign: "center", fontSize: 14, color: "#6B4A00", fontWeight: 700 }}>
        임시 화면입니다. 실제 결제는 되지 않아요. 1개월 일반결제 화면 구성을 먼저 보여 드려요.
      </div>
      <nav aria-label="임시 화면 단계" style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, padding: "16px 16px 0" }}>
        {STEPS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setStep(item.id)}
            style={{
              border: step === item.id ? "0" : "1px solid #D5DAE0",
              background: step === item.id ? "#0B6E8A" : "#FFFFFF",
              color: step === item.id ? "#FFFFFF" : "#3D434D",
              borderRadius: 999,
              padding: "8px 14px",
              fontWeight: 700,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {item.label}
          </button>
        ))}
      </nav>
      {step === "pricing" ? <PricingPreview onPick={openPlan} /> : null}
      {step === "choose" ? <ChoosePreview plan={plan} onPick={(next) => { setKind(next); setStep("checkout"); }} onBack={() => setStep("pricing")} /> : null}
      {step === "checkout" ? <CheckoutPreview plan={plan} kind={kind} until={until} onBack={() => setStep("choose")} onPay={() => setStep("success")} /> : null}
      {step === "success" ? <SuccessPreview planName={spec.name} amount={spec.amount} kind={kind} until={until} onManage={() => setStep("manage")} /> : null}
      {step === "manage" ? <ManagePreview planName={spec.name} amount={spec.amount} kind={kind} until={until} onPayAgain={() => { setKind("once"); setStep("checkout"); }} onSwitchAuto={() => { setKind("auto"); setStep("checkout"); }} /> : null}
      {step === "pricing" ? <PublicFooter /> : null}
    </div>
  );
}

function PricingPreview(props: { onPick: (plan: PlanCode, kind?: PayKind) => void }) {
  const basic = PLANS.basic;
  const pro = PLANS.pro;
  return (
    <main style={{ flexGrow: 1, width: "100%", boxSizing: "border-box", maxWidth: 1120, margin: "0 auto", padding: "40px 24px 72px", display: "flex", flexDirection: "column", gap: 28 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center" }}>
        <h1 style={{ margin: 0, fontSize: 36, lineHeight: 1.3, fontWeight: 800, letterSpacing: "-0.03em" }}>우리 가게에 맞는 요금제를 고르세요</h1>
        <p style={{ margin: 0, fontSize: 17, color: "#5B6270", lineHeight: 1.6 }}>매달 자동결제와 1개월 일반결제를 고를 수 있어요. 가격은 부가세 포함이에요.</p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(300px, 100%), 1fr))", gap: 20 }}>
        <PlanPreview name="베이직" badge="추천" blurb="하루 한 번 꾸준히 올리는 가게" amount={basic.amount} lines={[`글 만들고 발행 월 ${basic.monthlyPosts}회 (하루 ${basic.createLimit}번)`, `쇼츠 영상 월 ${basic.shortsPerMonth}편`, "SNS·블로그 바로 올리기", "사진·영상 보관 1GB"]} filled onAuto={() => props.onPick("basic", "auto")} onOnce={() => props.onPick("basic", "once")} />
        <PlanPreview name="프로" blurb="하루 두 번, 영상까지 챙기는 가게" amount={pro.amount} lines={[`글 만들고 발행 월 ${pro.monthlyPosts}회 (하루 ${pro.createLimit}번)`, `쇼츠 영상 월 ${pro.shortsPerMonth}편`, "SNS·블로그 바로 올리기", "사진·영상 보관 5GB · 먼저 만들기"]} onAuto={() => props.onPick("pro", "auto")} onOnce={() => props.onPick("pro", "once")} />
      </div>
    </main>
  );
}

function PlanPreview(props: { name: string; badge?: string; blurb: string; amount: number; lines: string[]; filled?: boolean; onAuto: () => void; onOnce: () => void }) {
  return (
    <section style={{ background: "#FFFFFF", border: props.filled ? "2px solid #0B6E8A" : "1px solid #E3E6EA", borderRadius: 20, padding: 28, display: "flex", flexDirection: "column", gap: 18 }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{props.name}</h2>
          {props.badge ? <span style={{ background: "#F2643A", color: "#FFFFFF", fontSize: 12, fontWeight: 800, borderRadius: 999, padding: "3px 10px" }}>{props.badge}</span> : null}
        </div>
        <p style={{ margin: "6px 0 0", fontSize: 14, color: "#5B6270" }}>{props.blurb}</p>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
        <span style={{ fontSize: 40, fontWeight: 800 }}>{money(props.amount)}</span>
        <span style={{ fontSize: 15, color: "#5B6270" }}>/ 월</span>
      </div>
      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 12, fontSize: 15, flexGrow: 1 }}>
        {props.lines.map((line) => <li key={line} style={{ display: "flex", gap: 10 }}>{check}<span>{line}</span></li>)}
      </ul>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <button type="button" onClick={props.onAuto} style={btn(true)}>매달 자동결제</button>
        <button type="button" onClick={props.onOnce} style={btn(false)}>1개월 일반결제</button>
      </div>
    </section>
  );
}

function ChoosePreview(props: { plan: PlanCode; onPick: (kind: PayKind) => void; onBack: () => void }) {
  const spec = PLANS[props.plan];
  return frame(
    <>
      <header style={{ height: 56, background: "#FFFFFF", borderBottom: "1px solid #E3E6EA", display: "flex", alignItems: "center", gap: 4, padding: "0 8px" }}>
        <button type="button" onClick={props.onBack} aria-label="요금제로 돌아가기" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center", border: 0, background: "transparent" }}>{back}</button>
        <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>결제 방법</h1>
      </header>
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14, flexGrow: 1 }}>
        <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: 18 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "#5B6270" }}>고른 요금제</span>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
            <b style={{ fontSize: 20 }}>{spec.name}</b>
            <b style={{ fontSize: 20 }}>{money(spec.amount)}</b>
          </div>
        </section>
        <button type="button" onClick={() => props.onPick("auto")} style={{ textAlign: "left", background: "#FFFFFF", border: "1.5px solid #0B6E8A", borderRadius: 16, padding: 18, cursor: "pointer" }}>
          <b style={{ display: "block", fontSize: 16 }}>매달 자동결제</b>
          <span style={{ display: "block", marginTop: 6, fontSize: 14, color: "#5B6270", lineHeight: 1.6 }}>카드를 등록하면 매달 같은 날 자동으로 결제돼요. 해지는 언제든 할 수 있어요.</span>
        </button>
        <button type="button" onClick={() => props.onPick("once")} style={{ textAlign: "left", background: "#FFFFFF", border: "1.5px solid #E3E6EA", borderRadius: 16, padding: 18, cursor: "pointer" }}>
          <b style={{ display: "block", fontSize: 16 }}>1개월 일반결제</b>
          <span style={{ display: "block", marginTop: 6, fontSize: 14, color: "#5B6270", lineHeight: 1.6 }}>이번 달만 결제해요. 카드가 저장되지 않고, 기간이 끝나면 자동으로 연장되지 않아요.</span>
        </button>
      </div>
    </>,
    720,
  );
}

function CheckoutPreview(props: { plan: PlanCode; kind: PayKind; until: string; onBack: () => void; onPay: () => void }) {
  const spec = PLANS[props.plan];
  const once = props.kind === "once";
  const [agreed, setAgreed] = useState([false, false, false]);
  const ready = agreed.every(Boolean);
  const terms = once
    ? ["(필수) 이용약관", "(필수) 개인정보 수집·이용", "(필수) 1개월 이용 후 자동 연장 없음"]
    : ["(필수) 이용약관", "(필수) 개인정보 수집·이용", "(필수) 매달 자동결제"];
  return frame(
    <>
      <header style={{ height: 56, background: "#FFFFFF", borderBottom: "1px solid #E3E6EA", display: "flex", alignItems: "center", gap: 4, padding: "0 8px" }}>
        <button type="button" onClick={props.onBack} aria-label="결제 방법으로 돌아가기" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center", border: 0, background: "transparent" }}>{back}</button>
        <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>결제하기</h1>
      </header>
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14, flexGrow: 1 }}>
        <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "#5B6270" }}>고른 요금제</span>
            <span style={{ fontSize: 13, fontWeight: 700, color: "#0B6E8A" }}>{once ? "1개월 일반결제" : "매달 자동결제"}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <b style={{ fontSize: 20 }}>{spec.name} · {once ? "1개월" : "월 결제"}</b>
            <b style={{ fontSize: 20 }}>{money(spec.amount)}</b>
          </div>
          <p style={{ margin: 0, fontSize: 14, color: "#3D434D", lineHeight: 1.6 }}>글 만들고 발행 월 {spec.monthlyPosts}회 (하루 {spec.createLimit}번) · 쇼츠 영상 월 {spec.shortsPerMonth}편</p>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, color: "#5B6270", borderTop: "1px solid #EEF0F2", paddingTop: 10 }}>
            <span>부가세 포함</span>
            <span>오늘 결제 {money(spec.amount)}</span>
          </div>
        </section>
        <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{once ? "카드 결제" : "결제 카드"}</h2>
          <div style={{ border: "1.5px dashed #9AA6B2", borderRadius: 12, padding: "18px 14px", background: "#FAFBFC", textAlign: "center" }}>
            <b style={{ fontSize: 15 }}>{once ? "일반 카드결제 창" : "포트원 카드 등록 창"}</b>
            <p style={{ margin: "8px 0 0", fontSize: 13, color: "#5B6270", lineHeight: 1.6 }}>
              {once ? "아래 버튼을 누르면 이번 달 요금만 결제해요. 카드는 저장하지 않아요." : "아래 버튼을 누르면 카드를 등록하고 매달 자동으로 결제해요."}
              <br />카드 번호는 결제대행사가 받고, 마중물ON은 저장하지 않아요.
            </p>
          </div>
        </section>
        <section style={{ background: "#EEF8FA", border: "1px solid #C5E3EA", borderRadius: 16, padding: "16px 18px" }}>
          <b style={{ fontSize: 15, color: "#075A71" }}>{once ? "이번만 결제돼요" : "매달 자동으로 결제돼요"}</b>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 14, color: "#0A2A33", lineHeight: 1.7 }}>
            {once ? (
              <>
                <li>오늘 {money(spec.amount)}만 결제돼요</li>
                <li>{props.until}까지 이용할 수 있어요</li>
                <li>기간이 끝나면 자동 연장되지 않아요</li>
                <li>계속 쓰려면 다시 결제하면 돼요</li>
              </>
            ) : (
              <>
                <li>오늘 {money(spec.amount)}, 다음부터 매달 같은 날 {money(spec.amount)}</li>
                <li>해지는 우리 가게 → 요금제에서 언제든 할 수 있어요</li>
              </>
            )}
          </ul>
        </section>
        <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: "8px 18px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, fontWeight: 800, minHeight: 48, borderBottom: "1px solid #EEF0F2" }}>
            <input type="checkbox" checked={ready} onChange={(event) => setAgreed([event.target.checked, event.target.checked, event.target.checked])} style={{ width: 20, height: 20, accentColor: "#0B6E8A" }} />아래 내용에 모두 동의해요
          </label>
          {terms.map((label, index) => (
            <label key={label} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, minHeight: 44 }}>
              <input type="checkbox" checked={agreed[index]} onChange={(event) => setAgreed(agreed.map((item, itemIndex) => itemIndex === index ? event.target.checked : item))} style={{ width: 20, height: 20, accentColor: "#0B6E8A" }} />{label}
            </label>
          ))}
        </section>
      </div>
      <div style={{ background: "#FFFFFF", borderTop: "1px solid #E3E6EA", padding: "12px 16px 22px" }}>
        <button type="button" onClick={props.onPay} style={{ width: "100%", background: ready ? "#0B6E8A" : "#9AA6B2", color: "#FFFFFF", border: 0, fontWeight: 800, fontSize: 17, borderRadius: 14, padding: 16, cursor: "pointer" }}>
          {once ? `${money(spec.amount)} 결제하기` : `카드 등록하고 ${money(spec.amount)} 결제`}
        </button>
      </div>
    </>,
    1180,
  );
}

function SuccessPreview(props: { planName: string; amount: number; kind: PayKind; until: string; onManage: () => void }) {
  const once = props.kind === "once";
  return frame(
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16, flexGrow: 1 }}>
      <h1 style={{ margin: "24px 0 0", fontSize: 24, fontWeight: 800 }}>결제가 끝났어요</h1>
      <p style={{ margin: 0, fontSize: 15, color: "#5B6270", lineHeight: 1.6 }}>{once ? "1개월 동안 요금제를 쓸 수 있어요. 자동으로 다시 결제되지 않아요." : "카드가 등록됐고, 다음 달부터 자동으로 결제돼요."}</p>
      <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 10, fontSize: 15 }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}><span>요금제</span><b>{props.planName} · {once ? "1개월" : "월 결제"}</b></div>
        <div style={{ display: "flex", justifyContent: "space-between" }}><span>결제 금액</span><b>{money(props.amount)}</b></div>
        <div style={{ display: "flex", justifyContent: "space-between" }}><span>{once ? "이용 종료" : "다음 결제"}</span><b>{props.until}</b></div>
      </section>
      <div style={{ flexGrow: 1 }} />
      <button type="button" onClick={props.onManage} style={btn(true)}>요금제 관리 보기</button>
    </div>,
    640,
  );
}

function ManagePreview(props: { planName: string; amount: number; kind: PayKind; until: string; onPayAgain: () => void; onSwitchAuto: () => void }) {
  const once = props.kind === "once";
  return (
    <>
      {frame(
        <>
          <header style={{ height: 56, background: "#FFFFFF", borderBottom: "1px solid #E3E6EA", display: "flex", alignItems: "center", padding: "0 16px" }}>
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>요금제 관리</h1>
          </header>
          <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
            <section style={{ background: "#FFFFFF", border: "2px solid #0B6E8A", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <b style={{ fontSize: 20 }}>{props.planName}</b>
                <span style={{ background: "#DDF1F5", color: "#075A71", fontSize: 12, fontWeight: 800, borderRadius: 999, padding: "4px 10px" }}>{once ? "1개월 이용 중" : "이용 중"}</span>
              </div>
              <p style={{ margin: 0, fontSize: 14, color: "#3D434D", lineHeight: 1.6 }}>
                {once ? `1개월 일반결제 · ${money(props.amount)}` : `월 ${money(props.amount)} · 다음 결제 ${props.until}`}
                <br />
                {once ? `${props.until}까지 이용 · 등록된 카드 없음` : "결제 카드 등록됨"}
              </p>
              {once ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <button type="button" onClick={props.onPayAgain} style={btn(true)}>1개월 더 결제</button>
                  <button type="button" onClick={props.onSwitchAuto} style={btn(false)}>매달 자동결제로 바꾸기</button>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 8 }}>
                  <span style={{ flex: 1, textAlign: "center", background: "#0B6E8A", color: "#FFFFFF", borderRadius: 12, padding: "12px 0", fontSize: 14, fontWeight: 700 }}>요금제 바꾸기</span>
                  <span style={{ flex: 1, textAlign: "center", border: "1px solid #D5DAE0", color: "#3D434D", borderRadius: 12, padding: "12px 0", fontSize: 14, fontWeight: 700 }}>카드 바꾸기</span>
                </div>
              )}
            </section>
          </div>
        </>,
        640,
      )}
    </>
  );
}
