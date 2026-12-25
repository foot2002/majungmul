import { useEffect, useState, type ReactNode } from "react";
import { FREE_GUEST_LIMIT, FREE_MEMBER_POSTS, FREE_SHORTS, PLANS, TOPUP, kstParts, won } from "@/billing/plans";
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

function money(amount: number) {
  return won(amount);
}

function digitsPhone(value: string) {
  return value.replace(/\D/g, "");
}

function validPhone(value: string) {
  const digits = digitsPhone(value);
  return digits.length === 10 || digits.length === 11;
}

function portOneErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    const message = String((error as { message?: unknown }).message || "").trim();
    if (message) return message;
  }
  return "결제 창을 열지 못했어요";
}

function dateLabel(value: string | null | undefined) {
  if (!value) return "";
  const parts = kstParts(new Date(value));
  return `${parts.year}년 ${parts.month + 1}월 ${parts.day}일`;
}

function frame(node: ReactNode, tall = 844) {
  return (
    <div style={{ background: "#E9ECEF", minHeight: "100vh" }}>
      <div style={{ width: 390, margin: "24px auto", boxShadow: "0 8px 30px rgba(0,0,0,.12)", borderRadius: 28, overflow: "hidden" }}>
        <div style={{ width: 390, minHeight: tall, boxSizing: "border-box", background: "#F7F8FA", fontFamily: font, color: "#16181D", letterSpacing: "-0.01em", display: "flex", flexDirection: "column" }}>
          {node}
        </div>
      </div>
    </div>
  );
}

function freeAgainLine() {
  return `가입 없이 바로 써요 · 무료로 가입하면 글 세트 ${FREE_MEMBER_POSTS}회·쇼츠 ${FREE_SHORTS}편을 한 번 더 받아요`;
}

function useCatalogPrices() {
  const [prices, setPrices] = useState({ basic: PLANS.basic.amount, pro: PLANS.pro.amount, topup: TOPUP.amount });
  useEffect(() => {
    void fetch("/api/billing/catalog").then((res) => res.json()).then((data) => {
      if (!data?.ok || !data.prices) return;
      setPrices({
        basic: Number(data.prices.basic) || 0,
        pro: Number(data.prices.pro) || 0,
        topup: Number(data.prices.topup) || 0,
      });
    }).catch(() => {});
  }, []);
  return prices;
}

export function PricingPage() {
  usePublicV2();
  const basic = PLANS.basic;
  const pro = PLANS.pro;
  const prices = useCatalogPrices();
  const again = freeAgainLine();
  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: "#F7F8FA", fontFamily: font, color: "#16181D", letterSpacing: "-0.01em" }}>
      <PublicHeader current="pricing" />
      <main id="plans" style={{ flexGrow: 1, width: "100%", boxSizing: "border-box", maxWidth: 1120, margin: "0 auto", padding: "56px 24px 72px", display: "flex", flexDirection: "column", gap: 40 }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}>
          <h1 style={{ margin: 0, fontSize: 40, lineHeight: 1.3, fontWeight: 800, letterSpacing: "-0.03em" }}>우리 가게에 맞는 요금제를 고르세요</h1>
          <p style={{ margin: 0, fontSize: 18, color: "#5B6270", lineHeight: 1.6 }}>사진 한 장, 한 줄이면 블로그·인스타·쇼츠까지. 매달 자동결제와 1개월 일반결제를 고를 수 있어요. 가격은 부가세 포함이에요.</p>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(300px, 100%), 1fr))", gap: 20, alignItems: "stretch" }}>
          <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 20, padding: 28, display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>무료 체험</h2>
              <p style={{ margin: 0, fontSize: 14, color: "#5B6270" }}>카드 등록 없이 먼저 써 보세요</p>
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}><span style={{ fontSize: 40, fontWeight: 800, letterSpacing: "-0.03em" }}>0원</span></div>
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 12, fontSize: 15, flexGrow: 1 }}>
              <li style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>{check}<span>글 세트 <b>{FREE_GUEST_LIMIT}회</b> (6개 채널 글을 한 번에)</span></li>
              <li style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>{check}<span>쇼츠 영상 <b>{FREE_SHORTS}편</b></span></li>
              <li style={{ margin: "-4px 0 0 30px", fontSize: 13, lineHeight: 1.6, color: "#5B6270" }}>{again}</li>
              <li style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>{check}<span>SNS·블로그 바로 올리기</span></li>
            </ul>
            <a href="/?mode=guest" style={{ display: "block", textAlign: "center", border: "1.5px solid #0B6E8A", color: "#0B6E8A", textDecoration: "none", fontWeight: 700, fontSize: 16, borderRadius: 14, padding: 14 }}>무료로 시작</a>
          </section>
          <PlanCard name="베이직" badge="추천" blurb="하루 한 번 꾸준히 올리는 가게" amount={prices.basic} unit="글 1세트 약 920원" lines={[`글 만들고 발행 월 ${basic.monthlyPosts}회 (하루 ${basic.createLimit}번)`, `쇼츠 영상 월 ${basic.shortsPerMonth}편`, "SNS·블로그 바로 올리기", "사진·영상 보관 1GB"]} autoHref="/billing/checkout?plan=basic&pay=auto" onceHref="/billing/checkout?plan=basic&pay=once" filled />
          <PlanCard name="프로" blurb="하루 두 번, 영상까지 챙기는 가게" amount={prices.pro} unit="글 1세트 약 830원" lines={[`글 만들고 발행 월 ${pro.monthlyPosts}회 (하루 ${pro.createLimit}번)`, `쇼츠 영상 월 ${pro.shortsPerMonth}편`, "SNS·블로그 바로 올리기", "사진·영상 보관 5GB · 먼저 만들기"]} autoHref="/billing/checkout?plan=pro&pay=auto" onceHref="/billing/checkout?plan=pro&pay=once" />
        </div>
        <div style={{ background: "#DDF1F5", borderRadius: 20, padding: "22px 28px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <b style={{ fontSize: 17, color: "#0A2A33" }}>쇼츠가 더 필요하면</b>
            <span style={{ fontSize: 15, color: "#3D434D" }}>이번 달 쇼츠를 다 쓰면 {TOPUP.points}편을 더 충전해요 · {money(prices.topup)}. 남은 횟수는 다음 달로 넘어가지 않아요</span>
          </div>
          <a href="/billing/checkout?plan=topup" style={{ background: "#FFFFFF", color: "#0B6E8A", border: "1.5px solid #0B6E8A", textDecoration: "none", fontWeight: 700, fontSize: 15, borderRadius: 12, padding: "11px 18px" }}>쇼츠 충전</a>
        </div>
        <section aria-labelledby="cmp-h" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <h2 id="cmp-h" style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>한눈에 비교</h2>
          <div style={{ overflowX: "auto" }}>
            <table style={{ minWidth: 640, width: "100%", borderCollapse: "separate", borderSpacing: 0, overflow: "clip", border: "1px solid #E3E6EA", borderRadius: 16, background: "#FFFFFF", fontSize: 15 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "34%", textAlign: "left", fontSize: 14, color: "#5B6270", fontWeight: 700, padding: "14px 16px" }}>항목</th>
                  <th scope="col" style={{ width: "22%", fontSize: 15, fontWeight: 800, padding: "14px 16px" }}>무료 체험</th>
                  <th scope="col" style={{ width: "22%", fontSize: 15, fontWeight: 800, background: "#EEF8FA", color: "#075A71", padding: "14px 16px" }}>베이직</th>
                  <th scope="col" style={{ width: "22%", fontSize: 15, fontWeight: 800, padding: "14px 16px" }}>프로</th>
                </tr>
              </thead>
              <tbody>
                <Compare row="글 만들고 발행 (블로그·인스타·쇼츠 대본·스레드·페북·당근)" free={`${FREE_GUEST_LIMIT}회`} basic={`월 ${basic.monthlyPosts}회 (하루 ${basic.createLimit}번)`} pro={`월 ${pro.monthlyPosts}회 (하루 ${pro.createLimit}번)`} />
                <Compare row="쇼츠 영상" free={`${FREE_SHORTS}편`} basic={`월 ${basic.shortsPerMonth}편`} pro={`월 ${pro.shortsPerMonth}편`} />
                <Compare row="SNS·블로그 바로 올리기" free="가능" basic="가능" pro="가능" />
                <Compare row="사진·영상 보관" free="7일" basic="1GB" pro="5GB" />
                <Compare row="만들기 순서" free="보통" basic="보통" pro="먼저" />
                <Compare row="상담" free="카카오톡" basic="카카오톡" pro="카카오톡·전화" />
                <tr>
                  <th scope="row" style={{ padding: "10px 16px" }} />
                  <td style={{ fontSize: 12, lineHeight: 1.55, color: "#5B6270", textAlign: "center", padding: "10px 16px" }}>{again}</td>
                  <td style={{ background: "#EEF8FA" }} />
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <section aria-labelledby="faq-h" style={{ display: "flex", flexDirection: "column" }}>
          <h2 id="faq-h" style={{ margin: "0 0 6px", fontSize: 24, fontWeight: 800 }}>자주 묻는 질문</h2>
          <Faq q="가입하지 않아도 쓸 수 있나요?" a={`네. "무료로 시작"을 누르면 가입 없이 글 세트 ${FREE_GUEST_LIMIT}회와 쇼츠 ${FREE_SHORTS}편을 써 볼 수 있어요. 무료로 가입하면 글 세트 ${FREE_MEMBER_POSTS}회와 쇼츠 ${FREE_SHORTS}편을 한 번 더 받아요. 카드는 등록하지 않아요.`} />
          <Faq q="무료 체험이 끝나면 자동으로 결제되나요?" a="아니요. 무료 체험은 카드를 등록하지 않아서 결제되지 않아요. 유료 요금제는 사장님이 직접 고르고 결제했을 때만 시작돼요." />
          <Faq q="1개월 일반결제는 자동으로 연장되나요?" a="아니요. 1개월 일반결제는 이번 달만 결제되고 카드가 저장되지 않아요. 기간이 끝나면 자동결제 없이 끝나요. 계속 쓰려면 다시 결제하거나 매달 자동결제로 바꾸면 돼요." />
          <Faq q="언제든 해지할 수 있나요?" a="네. 매달 자동결제는 우리 가게 → 요금제에서 바로 해지돼요. 해지해도 다음 결제일 전날까지는 그대로 쓸 수 있어요. 1개월 일반결제는 기간이 끝나면 자동으로 끝나요." />
          <Faq q="남은 횟수는 다음으로 넘어가나요?" a="아니요. 하루 글 횟수(베이직 1번, 프로 2번)는 그날이 끝나면 사라져요. 이번 달 글 횟수, 요금제 쇼츠, 충전한 쇼츠도 그 달이 지나면 남지 않고 다음 달에 새로 시작해요." />
          <Faq q="세금계산서를 받을 수 있나요?" a="카드로 결제하면 카드 영수증(매출전표)이 증빙이라 세금계산서는 따로 나오지 않아요. 사업자라면 이 영수증으로 부가세 공제를 받을 수 있어요. 영수증은 요금제 관리에서 언제든 볼 수 있어요." />
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}

function PlanCard(props: { name: string; badge?: string; blurb: string; amount: number; unit: string; lines: string[]; autoHref: string; onceHref: string; filled?: boolean }) {
  return (
    <section style={{ background: "#FFFFFF", border: props.filled ? "2px solid #0B6E8A" : "1px solid #E3E6EA", borderRadius: 20, padding: 28, display: "flex", flexDirection: "column", gap: 20, boxShadow: props.filled ? "0 12px 32px rgba(11,110,138,0.12)" : undefined }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{props.name}</h2>
          {props.badge ? <span style={{ background: "#F2643A", color: "#FFFFFF", fontSize: 12, fontWeight: 800, borderRadius: 999, padding: "3px 10px" }}>{props.badge}</span> : null}
        </div>
        <p style={{ margin: 0, fontSize: 14, color: "#5B6270" }}>{props.blurb}</p>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}><span style={{ fontSize: 40, fontWeight: 800, letterSpacing: "-0.03em" }}>{money(props.amount)}</span><span style={{ fontSize: 15, color: "#5B6270" }}>/ 월</span></div>
        <span style={{ fontSize: 14, color: "#0B6E8A", fontWeight: 700 }}>{props.unit}</span>
      </div>
      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 12, fontSize: 15, flexGrow: 1 }}>
        {props.lines.map((line) => <li key={line} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>{check}<span>{line}</span></li>)}
      </ul>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <a href={props.autoHref} style={{ display: "block", textAlign: "center", background: "#0B6E8A", color: "#FFFFFF", textDecoration: "none", fontWeight: 700, fontSize: 16, borderRadius: 14, padding: 15 }}>매달 자동결제</a>
        <a href={props.onceHref} style={{ display: "block", textAlign: "center", background: "transparent", color: "#0B6E8A", border: "1.5px solid #0B6E8A", textDecoration: "none", fontWeight: 700, fontSize: 16, borderRadius: 14, padding: 14 }}>1개월 일반결제</a>
      </div>
    </section>
  );
}

function Compare(props: { row: string; free: string; basic: string; pro: string }) {
  const cell = { padding: "14px 16px", borderBottom: "1px solid #E3E6EA", textAlign: "center" as const };
  return (
    <tr>
      <th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 500 }}>{props.row}</th>
      <td style={cell}>{props.free}</td>
      <td style={{ ...cell, background: "#EEF8FA", fontWeight: 700 }}>{props.basic}</td>
      <td style={cell}>{props.pro}</td>
    </tr>
  );
}

function Faq(props: { q: string; a: string }) {
  return (
    <details style={{ borderBottom: "1px solid #E3E6EA" }}>
      <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 16, listStyle: "none", padding: "18px 0" }}>{props.q}</summary>
      <p style={{ margin: "0 0 18px", color: "#3D434D", lineHeight: 1.7 }}>{props.a}</p>
    </details>
  );
}

async function requireUser(next: string) {
  const me = await fetch("/api/auth/me").then((res) => res.json()).catch(() => null);
  if (me?.ok && me.user) return true;
  sessionStorage.setItem("mj_next", next);
  location.assign("/?view=login");
  return false;
}

export function CheckoutPage(props: { plan?: string; pay?: string } = {}) {
  usePublicV2();
  const [plan, setPlan] = useState(() => props.plan || (typeof location === "undefined" ? "basic" : new URLSearchParams(location.search).get("plan") || "basic"));
  const [payMode, setPayMode] = useState(() => props.pay ?? (typeof location === "undefined" ? "" : new URLSearchParams(location.search).get("pay") || ""));
  const topup = plan === "topup";
  const cardChange = plan === "card";
  const once = !topup && !cardChange && payMode === "once";
  const spec = plan === "pro" ? PLANS.pro : PLANS.basic;
  const prices = useCatalogPrices();
  const amount = topup || cardChange ? (topup ? prices.topup : 0) : plan === "pro" ? prices.pro : prices.basic;
  const day = kstParts(new Date()).day;
  const until = (() => {
    const end = new Date();
    end.setMonth(end.getMonth() + 1);
    return `${end.getFullYear()}년 ${end.getMonth() + 1}월 ${end.getDate()}일`;
  })();
  const [agreed, setAgreed] = useState([false, false, false]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [switchFromOnce, setSwitchFromOnce] = useState(false);
  const ready = agreed.every(Boolean);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    setPlan(params.get("plan") || "basic");
    setPayMode(params.get("pay") || "");
    void requireUser(location.pathname + location.search).then((ok) => {
      if (!ok) return;
      void fetch("/api/auth/me").then((res) => res.json()).then((data) => {
        if (data?.user?.name) setBuyerName(String(data.user.name));
      }).catch(() => {});
      void fetch("/api/billing/me").then((res) => res.json()).then((data) => {
        if (data?.plan?.payMode === "once" && (params.get("pay") || "") === "auto") setSwitchFromOnce(true);
      }).catch(() => {});
    });
  }, []);
  async function pay() {
    if (busy) return;
    if (!ready) {
      setError("필수 항목에 동의해 주세요");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const kind = topup ? "topup" : cardChange ? "card_change" : once ? "once" : "subscribe";
      if (topup) {
        const me = await fetch("/api/billing/me").then((res) => res.json()).catch(() => null);
        if (me?.card) {
          const yes = window.confirm(`등록된 카드로 ${money(prices.topup)} 결제할게요`);
          if (!yes) { setBusy(false); return; }
          const paid = await fetch("/api/billing/topup", { method: "POST" }).then((res) => res.json());
          if (paid.ok) location.assign(`/billing/success?amount=${prices.topup}&receipt=${encodeURIComponent(paid.receiptUrl || "")}&kind=topup`);
          else location.assign(`/billing/fail?message=${encodeURIComponent(paid.message || "결제가 안 됐어요")}`);
          return;
        }
      }
      if (!buyerName.trim()) {
        setError("결제자 이름을 입력해 주세요");
        setBusy(false);
        return;
      }
      if (!validPhone(buyerPhone)) {
        setError("휴대폰 번호를 입력해 주세요");
        setBusy(false);
        return;
      }
      const intent = await fetch("/api/billing/intent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, plan: kind === "subscribe" || kind === "once" ? spec.code : undefined }),
      }).then((res) => res.json());
      if (!intent.ok) {
        if (intent.code === "ALREADY_SUBSCRIBED") {
          location.assign("/billing");
          return;
        }
        if (intent.error === "로그인해 주세요") {
          sessionStorage.setItem("mj_next", location.pathname + location.search);
          location.assign("/?view=login");
          return;
        }
        setError(intent.message || intent.error || "결제 준비에 실패했어요");
        setBusy(false);
        return;
      }
      if (!intent.storeId || !intent.channelKey) {
        setError("결제 설정이 아직 없어요");
        setBusy(false);
        return;
      }
      const origin = location.origin;
      const PortOne = await import("@portone/browser-sdk/v2");
      if (once) {
        const paid = await PortOne.requestPayment({
          storeId: intent.storeId,
          channelKey: intent.channelKey,
          paymentId: intent.paymentId || intent.intentId,
          orderName: `마중물ON ${spec.name} (1개월)`,
          totalAmount: Number(intent.amount) || amount,
          currency: "KRW",
          payMethod: "CARD",
          customer: {
            customerId: intent.customerKey,
            email: intent.customerEmail,
            fullName: buyerName.trim() || intent.customerName || "사장님",
            phoneNumber: digitsPhone(buyerPhone),
          },
          redirectUrl: `${origin}/billing/success?intent=${encodeURIComponent(intent.intentId)}&customerKey=${encodeURIComponent(intent.customerKey)}&paymentId=${encodeURIComponent(intent.paymentId || intent.intentId)}`,
        });
        if (!paid) return;
        if (paid.code !== undefined) {
          setError(paid.message || "결제를 완료하지 못했어요");
          setBusy(false);
          return;
        }
        const confirmed = await fetch("/api/billing/confirm", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            intentId: intent.intentId,
            customerKey: intent.customerKey,
            paymentId: paid.paymentId || intent.paymentId || intent.intentId,
          }),
        }).then((res) => res.json());
        if (!confirmed.ok) {
          location.assign(`/billing/fail?message=${encodeURIComponent(confirmed.message || "결제가 안 됐어요")}`);
          return;
        }
        location.assign(`/billing/success?amount=${confirmed.amount || amount}&receipt=${encodeURIComponent(confirmed.receiptUrl || "")}&kind=once&next=${encodeURIComponent(confirmed.nextBillingAt || "")}`);
        return;
      }
      const issued = await PortOne.requestIssueBillingKey({
        storeId: intent.storeId,
        channelKey: intent.channelKey,
        billingKeyMethod: "CARD",
        issueId: intent.intentId,
        issueName: topup ? "마중물ON 쇼츠 충전" : cardChange ? "마중물ON 카드 변경" : `${spec.name} 월 결제`,
        displayAmount: amount,
        currency: "KRW",
        customer: {
          customerId: intent.customerKey,
          email: intent.customerEmail,
          fullName: buyerName.trim() || intent.customerName || "사장님",
          phoneNumber: digitsPhone(buyerPhone),
        },
        offerPeriod: { interval: "1m" },
        redirectUrl: `${origin}/billing/success?intent=${encodeURIComponent(intent.intentId)}&customerKey=${encodeURIComponent(intent.customerKey)}`,
      });
      if (!issued) return;
      if (issued.code !== undefined) {
        setError(issued.message || "카드 등록을 완료하지 못했어요");
        setBusy(false);
        return;
      }
      if (!issued.billingKey || issued.billingKey === "NEEDS_CONFIRMATION") {
        setError("카드 등록 결과를 확인하지 못했어요");
        setBusy(false);
        return;
      }
      const confirmed = await fetch("/api/billing/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          intentId: intent.intentId,
          customerKey: intent.customerKey,
          billingKey: issued.billingKey,
        }),
      }).then((res) => res.json());
      if (!confirmed.ok) {
        location.assign(`/billing/fail?message=${encodeURIComponent(confirmed.message || "결제가 안 됐어요")}`);
        return;
      }
      location.assign(`/billing/success?amount=${confirmed.amount || amount}&receipt=${encodeURIComponent(confirmed.receiptUrl || "")}&kind=${encodeURIComponent(confirmed.kind || "")}&next=${encodeURIComponent(confirmed.nextBillingAt || "")}&cardCompany=${encodeURIComponent(confirmed.cardCompany || "")}&cardNumber=${encodeURIComponent(confirmed.cardNumber || "")}`);
    } catch (caught) {
      setError(portOneErrorMessage(caught));
      setBusy(false);
    }
  }
  const title = cardChange ? "카드 바꾸기" : topup ? "쇼츠 충전" : once ? `${spec.name} · 1개월` : `${spec.name} · 월 결제`;
  const detail = topup ? "쇼츠 영상 5편" : cardChange ? "다음 결제부터 이 카드로 결제돼요" : `글 만들고 발행 월 ${spec.monthlyPosts}회 (하루 ${spec.createLimit}번) · 쇼츠 영상 월 ${spec.shortsPerMonth}편`;
  const terms = once
    ? ["(필수) 이용약관", "(필수) 개인정보 수집·이용", "(필수) 1개월 이용 후 자동 연장 없음"]
    : topup
      ? ["(필수) 이용약관", "(필수) 개인정보 수집·이용", "(필수) 이번만 결제"]
      : ["(필수) 이용약관", "(필수) 개인정보 수집·이용", "(필수) 매달 자동결제"];
  if (!topup && !cardChange && payMode !== "once" && payMode !== "auto") {
    return frame(
      <>
        <header style={{ height: 56, background: "#FFFFFF", borderBottom: "1px solid #E3E6EA", display: "flex", alignItems: "center", gap: 4, padding: "0 8px" }}>
          <a href="/pricing" aria-label="요금제로 돌아가기" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center" }}>{back}</a>
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>결제 방법</h1>
        </header>
        <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14, flexGrow: 1 }}>
          <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: 18 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "#5B6270" }}>고른 요금제</span>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
              <b style={{ fontSize: 20 }}>{spec.name}</b>
              <b style={{ fontSize: 20 }}>{money(amount)}</b>
            </div>
          </section>
          <a href={`/billing/checkout?plan=${spec.code}&pay=auto`} style={{ textAlign: "left", background: "#FFFFFF", border: "1.5px solid #0B6E8A", borderRadius: 16, padding: 18, textDecoration: "none", color: "#16181D" }}>
            <b style={{ display: "block", fontSize: 16 }}>매달 자동결제</b>
            <span style={{ display: "block", marginTop: 6, fontSize: 14, color: "#5B6270", lineHeight: 1.6 }}>카드를 등록하면 매달 같은 날 자동으로 결제돼요. 해지는 언제든 할 수 있어요.</span>
          </a>
          <a href={`/billing/checkout?plan=${spec.code}&pay=once`} style={{ textAlign: "left", background: "#FFFFFF", border: "1.5px solid #E3E6EA", borderRadius: 16, padding: 18, textDecoration: "none", color: "#16181D" }}>
            <b style={{ display: "block", fontSize: 16 }}>1개월 일반결제</b>
            <span style={{ display: "block", marginTop: 6, fontSize: 14, color: "#5B6270", lineHeight: 1.6 }}>이번 달만 결제해요. 카드가 저장되지 않고, 기간이 끝나면 자동으로 연장되지 않아요.</span>
          </a>
        </div>
      </>,
      720,
    );
  }
  return frame(
    <>
      <header style={{ height: 56, background: "#FFFFFF", borderBottom: "1px solid #E3E6EA", display: "flex", alignItems: "center", gap: 4, padding: "0 8px" }}>
        <a href="/pricing" aria-label="요금제로 돌아가기" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center" }}>{back}</a>
        <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>결제하기</h1>
      </header>
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14, flexGrow: 1 }}>
        <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: "#5B6270" }}>고른 요금제</span>
            <a href="/pricing" style={{ fontSize: 13, fontWeight: 700, textDecoration: "none" }}>바꾸기</a>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <b style={{ fontSize: 20 }}>{title}</b>
            <b style={{ fontSize: 20 }}>{cardChange || switchFromOnce ? "0원" : money(amount)}</b>
          </div>
          <p style={{ margin: 0, fontSize: 14, color: "#3D434D", lineHeight: 1.6 }}>{detail}</p>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, color: "#5B6270", borderTop: "1px solid #EEF0F2", paddingTop: 10 }}><span>부가세 포함</span><span>{cardChange || switchFromOnce ? "결제는 없어요" : `오늘 결제 ${money(amount)}`}</span></div>
        </section>
        <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{once ? "카드 결제" : "결제 카드"}</h2>
          <div style={{ border: "1.5px dashed #9AA6B2", borderRadius: 12, padding: "18px 14px", background: "#FAFBFC", display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
            <b style={{ fontSize: 15 }}>{once ? "포트원 일반 결제 창" : "포트원 카드 등록 창"}</b>
            <span style={{ fontSize: 13, color: "#5B6270", lineHeight: 1.6 }}>{once ? "아래 버튼을 누르면 이번 달 요금만 결제해요." : "아래 버튼을 누르면 포트원 결제 창이 열려요."}<br />카드 번호는 결제대행사가 받고, 마중물ON은 저장하지 않아요.</span>
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 700, color: "#5B6270" }}>
            결제자 이름
            <input value={buyerName} onChange={(event) => setBuyerName(event.target.value)} autoComplete="name" style={{ height: 44, border: "1px solid #D5DAE0", borderRadius: 10, padding: "0 12px", fontSize: 15, color: "#16181D" }} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, fontWeight: 700, color: "#5B6270" }}>
            휴대폰 번호
            <input value={buyerPhone} onChange={(event) => setBuyerPhone(event.target.value)} inputMode="tel" autoComplete="tel" placeholder="01012345678" style={{ height: 44, border: "1px solid #D5DAE0", borderRadius: 10, padding: "0 12px", fontSize: 15, color: "#16181D" }} />
          </label>
          <p style={{ margin: 0, fontSize: 13, color: "#5B6270", lineHeight: 1.6 }}>결제하면 카드 영수증이 나와요. 사업자라면 이 영수증으로 부가세 공제를 받을 수 있어요.</p>
        </section>
        {cardChange ? null : (
          <section style={{ background: "#EEF8FA", border: "1px solid #C5E3EA", borderRadius: 16, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
            <b style={{ fontSize: 15, color: "#075A71" }}>{switchFromOnce ? "이용 기간이 끝난 뒤부터 매달 결제돼요" : topup || once ? "이번만 결제돼요" : "매달 자동으로 결제돼요"}</b>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, color: "#0A2A33", lineHeight: 1.7 }}>
              {once ? (
                <>
                  <li>오늘 {money(amount)}만 결제돼요</li>
                  <li>{until}까지 이용할 수 있어요</li>
                  <li>기간이 끝나면 자동 연장되지 않아요</li>
                  <li>계속 쓰려면 다시 결제하면 돼요</li>
                </>
              ) : (
                <>
                  <li>{switchFromOnce ? "오늘은 결제되지 않아요" : topup ? `오늘 ${money(amount)}` : `오늘 ${money(amount)}, 다음부터 매달 ${day}일에 ${money(amount)}`}</li>
                  <li>{switchFromOnce ? `${until}까지는 지금 이용 기간을 그대로 써요` : "해지는 우리 가게 → 요금제에서 언제든 할 수 있어요"}</li>
                  <li>{switchFromOnce ? "그다음부터 매달 같은 날 자동으로 결제돼요" : "해지해도 다음 결제일 전날까지 그대로 써요"}</li>
                </>
              )}
            </ul>
          </section>
        )}
        <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: "8px 18px", display: "flex", flexDirection: "column" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, fontWeight: 800, minHeight: 48, borderBottom: "1px solid #EEF0F2" }}>
            <input type="checkbox" checked={ready} onChange={(event) => setAgreed([event.target.checked, event.target.checked, event.target.checked])} style={{ width: 20, height: 20, accentColor: "#0B6E8A" }} />아래 내용에 모두 동의해요
          </label>
          {terms.map((label, index) => (
            <div key={label} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14 }}>
                <input type="checkbox" checked={agreed[index]} onChange={(event) => setAgreed(agreed.map((item, itemIndex) => itemIndex === index ? event.target.checked : item))} style={{ width: 20, height: 20, accentColor: "#0B6E8A" }} />{label}
              </label>
              <a href={index === 0 ? "#terms" : index === 1 ? "#privacy" : "#billing"} style={{ fontSize: 13 }}>보기</a>
            </div>
          ))}
        </section>
        {error ? <p style={{ margin: 0, color: "#C2410C", fontSize: 14 }}>{error}</p> : null}
      </div>
      <div style={{ background: "#FFFFFF", borderTop: "1px solid #E3E6EA", padding: "12px 16px 22px" }}>
        <button type="button" disabled={busy} onClick={() => void pay()} style={{ width: "100%", textAlign: "center", background: ready ? "#0B6E8A" : "#9AA6B2", color: "#FFFFFF", border: 0, fontWeight: 800, fontSize: 17, borderRadius: 14, padding: 16 }}>{cardChange ? "카드 바꾸기" : switchFromOnce ? "카드 등록하고 자동결제 시작" : once ? `${money(amount)} 결제하기` : `카드 등록하고 ${money(amount)} 결제`}</button>
      </div>
    </>,
    1220,
  );
}

export function SuccessPage() {
  usePublicV2();
  const [view, setView] = useState<{ amount: string; next: string; card: string; receipt: string; name: string; once?: boolean } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const intent = params.get("intent");
    const billingKey = params.get("billingKey");
    const paymentId = params.get("paymentId");
    const customerKey = params.get("customerKey");
    const failCode = params.get("code");
    if (failCode) {
      location.replace(`/billing/fail?message=${encodeURIComponent(params.get("message") || params.get("pgMessage") || "결제가 안 됐어요")}`);
      return;
    }
    const fillFromMe = (receiptUrl: string) => {
      const query = receiptUrl ? `?receipt=${encodeURIComponent(receiptUrl)}` : "";
      void fetch(`/api/billing/me${query}`).then((res) => res.json()).then((data) => {
        if (!data?.ok) return;
        setView((current) => current ? {
          ...current,
          next: dateLabel(data.nextBillingAt) || dateLabel(data.plan?.nextBillingAt) || current.next,
          card: current.once ? current.card : current.card || (data.card ? `${data.card.company || "카드"} ••••${String(data.card.number || "").slice(-4)}` : ""),
          receipt: current.receipt || String(data.payments?.[0]?.receiptUrl || ""),
        } : current);
      }).catch(() => {});
    };
    if (intent && customerKey && paymentId && !billingKey) {
      void fetch("/api/billing/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ intentId: intent, customerKey, paymentId }),
      }).then((res) => res.json()).then((data) => {
        if (!data.ok) {
          location.replace(`/billing/fail?message=${encodeURIComponent(data.message || "결제가 안 됐어요")}`);
          return;
        }
        setView({
          amount: money(Number(data.amount || 0)),
          next: dateLabel(data.nextBillingAt),
          card: "일반 결제",
          receipt: data.receiptUrl || "",
          name: "1개월 결제",
          once: true,
        });
      }).catch(() => setError("결제 결과를 확인하지 못했어요."));
      return;
    }
    if (!intent || !billingKey || !customerKey) {
      const cardCompany = params.get("cardCompany") || "";
      const cardNumber = params.get("cardNumber") || "";
      setView({
        amount: money(Number(params.get("amount") || 0)),
        next: dateLabel(params.get("next")),
        card: cardCompany || cardNumber ? `${cardCompany || "카드"} ••••${cardNumber.slice(-4)}` : "",
        receipt: params.get("receipt") || "",
        name: params.get("kind") === "card_change" ? "카드 변경" : params.get("kind") === "once" ? "1개월 결제" : params.get("kind") === "subscribe" ? "월 결제" : "쇼츠 충전",
        once: params.get("kind") === "once",
      });
      fillFromMe(params.get("receipt") || "");
      return;
    }
    void fetch("/api/billing/confirm", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ intentId: intent, customerKey, billingKey }),
    }).then((res) => res.json()).then((data) => {
      if (!data.ok) {
        location.replace(`/billing/fail?message=${encodeURIComponent(data.message || "결제가 안 됐어요")}`);
        return;
      }
      const masked = String(data.cardNumber || "");
      setView({
        amount: money(Number(data.amount || 0)),
        next: dateLabel(data.nextBillingAt),
        card: `${data.cardCompany || "카드"} ••••${masked.slice(-4)}`,
        receipt: data.receiptUrl || "",
        name: data.kind === "topup" ? "쇼츠 충전" : data.kind === "card_change" ? "카드 변경" : data.kind === "once" ? "1개월 결제" : "월 결제",
        once: data.kind === "once",
      });
      if (!data.nextBillingAt) fillFromMe(String(data.receiptUrl || ""));
    }).catch(() => setError("결제 결과를 확인하지 못했어요."));
  }, []);
  return frame(
    <div style={{ background: "#FFFFFF", minHeight: 844, display: "flex", flexDirection: "column", padding: "56px 20px 24px", gap: 28 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}>
        <div style={{ width: 76, height: 76, borderRadius: "50%", background: "#DDF1F5", display: "flex", alignItems: "center", justifyContent: "center" }}>{check}</div>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>결제가 완료됐어요</h1>
        <p style={{ margin: 0, fontSize: 15, color: "#5B6270", lineHeight: 1.6 }}>{error || "이제 글을 만들고 올릴 수 있어요."}</p>
      </div>
      {view ? (
        <dl style={{ margin: 0, background: "#F7F8FA", borderRadius: 16, padding: "6px 18px" }}>
          <Row k="요금제" v={view.name} />
          <Row k="결제 금액" v={view.amount} />
          <Row k={view.once ? "이용 종료" : "다음 결제일"} v={view.next || "-"} />
          <Row k="결제 카드" v={view.card || "-"} last />
        </dl>
      ) : <p>결제 결과를 확인하고 있어요.</p>}
      {view?.receipt ? <a href={view.receipt} target="_blank" rel="noopener noreferrer" style={{ textAlign: "center", border: "1px solid #D5DAE0", borderRadius: 12, padding: "12px 0", textDecoration: "none", color: "#3D434D", fontSize: 14, fontWeight: 700 }}>영수증 보기</a> : null}
      <div style={{ flexGrow: 1 }} />
      <a href="/" style={{ display: "block", textAlign: "center", background: "#0B6E8A", color: "#FFFFFF", textDecoration: "none", fontWeight: 800, fontSize: 17, borderRadius: 14, padding: 16 }}>첫 글 만들러 가기</a>
      <p style={{ margin: 0, fontSize: 13, color: "#5B6270", textAlign: "center" }}>결제 내역과 해지는 우리 가게 → 요금제에서 할 수 있어요.</p>
    </div>,
  );
}

function Row(props: { k: string; v: string; last?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", borderBottom: props.last ? "0" : "1px solid #E9ECEF" }}>
      <dt style={{ color: "#5B6270", fontSize: 14 }}>{props.k}</dt>
      <dd style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>{props.v}</dd>
    </div>
  );
}

export function FailPage() {
  usePublicV2();
  const [message, setMessage] = useState("카드사에서 결제를 받지 않았어요.");
  useEffect(() => {
    const next = new URLSearchParams(location.search).get("message");
    if (next) setMessage(next);
  }, []);
  return frame(
    <div style={{ background: "#FFFFFF", minHeight: 844, display: "flex", flexDirection: "column", padding: "56px 20px 24px", gap: 24 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, textAlign: "center" }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>결제가 안 됐어요</h1>
        <p style={{ margin: 0, fontSize: 15, color: "#5B6270", lineHeight: 1.6 }}>카드사에서 결제를 받지 않았어요.<br />카드를 확인하고 다시 시도해 주세요.</p>
      </div>
      <section style={{ background: "#F7F8FA", borderRadius: 16, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: "#5B6270" }}>카드사가 알려준 이유</span>
        <b style={{ fontSize: 15 }}>{message}</b>
        <span style={{ fontSize: 13, color: "#5B6270", lineHeight: 1.6 }}>예: 한도 초과, 유효기간 만료, 정지된 카드</span>
      </section>
      <section style={{ background: "#EEF8FA", border: "1px solid #C5E3EA", borderRadius: 16, padding: "16px 18px" }}>
        <b style={{ fontSize: 15, color: "#075A71" }}>정기결제가 실패한 경우</b>
        <p style={{ margin: "6px 0 0", fontSize: 14, color: "#0A2A33", lineHeight: 1.7 }}>7일 동안은 지금 요금제를 그대로 쓸 수 있어요. 그 안에 카드를 바꾸면 끊김 없이 이어져요.</p>
      </section>
      <div style={{ flexGrow: 1 }} />
      <a href="/billing/checkout?plan=basic" style={{ display: "block", textAlign: "center", background: "#0B6E8A", color: "#FFFFFF", textDecoration: "none", fontWeight: 800, fontSize: 17, borderRadius: 14, padding: 16 }}>다른 카드로 다시 시도</a>
      <a href="#contact" style={{ display: "block", textAlign: "center", border: "1px solid #D5DAE0", color: "#3D434D", textDecoration: "none", fontWeight: 700, fontSize: 15, borderRadius: 14, padding: 14 }}>카카오톡으로 문의하기</a>
    </div>,
  );
}

type Me = {
  plan: { code: string; name: string; amount: number; status: string; nextBillingAt: string; cancelAtPeriodEnd: boolean; pendingPlanCode: string | null; dailyLimit: number; payMode?: string } | null;
  card: { company: string; number: string } | null;
  usage: { today: number; dailyLimit: number; month: number; postsUsed: number; postsLimit: number; postsPeriod: string; shortsRemaining: number; shortsLimit: number; topupShorts: number };
  payments: { at: string; name: string; amountLabel: string; receiptUrl: string }[];
};

export function ManagePage() {
  usePublicV2();
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    void requireUser("/billing").then((ok) => {
      if (!ok) return;
      void fetch("/api/billing/me").then((res) => res.json()).then((data) => { if (data.ok) setMe(data); });
    });
  }, []);
  const prices = useCatalogPrices();
  const plan = me?.plan;
  const free = !plan;
  const postLimit = me?.usage.postsLimit || 5;
  const limit = free ? postLimit : plan.dailyLimit || 1;
  const shortsLimit = me?.usage.shortsLimit || (free ? 2 : 0);
  const shortsUsed = Math.max(0, shortsLimit - (me?.usage.shortsRemaining || 0));
  const pending = plan?.pendingPlanCode === "basic" ? `${dateLabel(plan.nextBillingAt)}부터 베이직` : "";
  const once = plan?.payMode === "once";
  return (
    <>
      <PublicHeader current="billing" />
      {frame(
    <>
      <header style={{ height: 56, background: "#FFFFFF", borderBottom: "1px solid #E3E6EA", display: "flex", alignItems: "center", gap: 4, padding: "0 8px" }}>
        <a href="/" aria-label="우리 가게로 돌아가기" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center" }}>{back}</a>
        <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>요금제 관리</h1>
      </header>
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
        <section style={{ background: "#FFFFFF", border: "2px solid #0B6E8A", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><b style={{ fontSize: 20 }}>{plan?.name || "무료 체험"}</b><span style={{ background: "#DDF1F5", color: "#075A71", fontSize: 12, fontWeight: 800, borderRadius: 999, padding: "4px 10px" }}>{once ? "1개월 이용 중" : plan?.status === "canceled" ? "해지 예약" : plan ? "이용 중" : "체험"}</span></div>
          <p style={{ margin: 0, fontSize: 14, color: "#3D434D", lineHeight: 1.6 }}>{plan ? (once ? `1개월 일반결제 · ${money(plan.amount)}` : `월 ${money(plan.amount)} · 다음 결제 ${dateLabel(plan.nextBillingAt)}`) : "요금제를 고르면 매일 글을 만들 수 있어요."}<br />{once ? `${dateLabel(plan?.nextBillingAt)}까지 이용 · 등록된 카드 없음` : me?.card ? `결제 카드 ${me.card.company} ••••${me.card.number.slice(-4)}` : "등록된 카드 없음"}{pending ? <><br />{pending}</> : null}</p>
          {once ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <a href={`/billing/checkout?plan=${plan?.code || "basic"}&pay=once`} style={{ textAlign: "center", background: "#0B6E8A", color: "#FFFFFF", borderRadius: 12, padding: "12px 0", textDecoration: "none", fontSize: 14, fontWeight: 700 }}>1개월 더 결제</a>
              <a href={`/billing/checkout?plan=${plan?.code || "basic"}&pay=auto`} style={{ textAlign: "center", border: "1.5px solid #0B6E8A", color: "#0B6E8A", borderRadius: 12, padding: "12px 0", textDecoration: "none", fontSize: 14, fontWeight: 700 }}>매달 자동결제로 바꾸기</a>
            </div>
          ) : (
            <div style={{ display: "flex", gap: 8 }}>
              <a href="/pricing" style={{ flex: 1, textAlign: "center", background: "#0B6E8A", color: "#FFFFFF", borderRadius: 12, padding: "12px 0", textDecoration: "none", fontSize: 14, fontWeight: 700 }}>요금제 바꾸기</a>
              <a href="/billing/checkout?plan=card" style={{ flex: 1, textAlign: "center", border: "1px solid #D5DAE0", color: "#3D434D", borderRadius: 12, padding: "12px 0", textDecoration: "none", fontSize: 14, fontWeight: 700 }}>카드 바꾸기</a>
            </div>
          )}
          {plan?.status === "canceled" && !once ? <button type="button" onClick={() => void fetch("/api/billing/resume", { method: "POST" }).then(() => location.reload())} style={{ border: 0, background: "transparent", color: "#0B6E8A", fontWeight: 700 }}>해지 취소</button> : null}
        </section>
        <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>사용량</h2>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span>{free ? "글 세트" : "오늘 발행"}</span><b>{free ? me?.usage.postsUsed || 0 : me?.usage.today || 0} / {limit}회</b></div>
            <div style={{ height: 10, background: "#EEF0F2", borderRadius: 999 }}><div style={{ width: `${Math.min(100, (((free ? me?.usage.postsUsed : me?.usage.today) || 0) / limit) * 100)}%`, height: 10, background: "#0B6E8A", borderRadius: 999 }} /></div>
            <span style={{ fontSize: 12, color: "#5B6270" }}>{free ? `무료 요금제는 글 세트 ${limit}회, 쇼츠 ${shortsLimit}편이에요.` : `이번 달 ${me?.usage.month || 0}회 올렸어요 · 매일 ${limit}회씩 새로 생겨요`}</span>
          </div>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span>{free ? "쇼츠" : "이번 달 쇼츠 영상"}</span><b>{shortsUsed} / {shortsLimit}편</b></div>
            <div style={{ height: 10, background: "#EEF0F2", borderRadius: 999 }}><div style={{ width: `${shortsLimit ? Math.min(100, (shortsUsed / shortsLimit) * 100) : 0}%`, height: 10, background: "#F2643A", borderRadius: 999 }} /></div>
            <span style={{ fontSize: 12, color: "#5B6270" }}>충전한 쇼츠 {me?.usage.topupShorts || 0}편 (이번 달이 지나면 사라져요)</span>
          </div>
          <a href="/billing/checkout?plan=topup" style={{ textAlign: "center", border: "1.5px solid #0B6E8A", color: "#0B6E8A", borderRadius: 12, padding: "12px 0", textDecoration: "none", fontSize: 14, fontWeight: 700 }}>쇼츠 5편 충전 · {money(prices.topup)}</a>
        </section>
        <section style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 16, padding: 18 }}>
          <h2 style={{ margin: "0 0 10px", fontSize: 16, fontWeight: 800 }}>결제 내역</h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <tbody>
              {(me?.payments || []).map((item, index) => (
                <tr key={`${item.at}-${index}`}>
                  <td style={{ padding: "8px 0" }}>{dateLabel(item.at)}</td>
                  <td>{item.name}</td>
                  <td style={{ textAlign: "right", fontWeight: 700 }}>{item.amountLabel}</td>
                  <td style={{ textAlign: "right" }}>{item.receiptUrl ? <a href={item.receiptUrl} target="_blank" rel="noopener noreferrer">보기</a> : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        {plan && plan.status !== "canceled" && !once ? <a href="/billing/cancel" style={{ alignSelf: "center", fontSize: 14, color: "#5B6270", padding: "12px 16px" }}>구독 해지</a> : null}
      </div>
    </>,
    910,
  )}
    </>
  );
}

export function CancelPage() {
  usePublicV2();
  const [reason, setReason] = useState("");
  const [until, setUntil] = useState("다음 결제일");
  const reasons = ["가격이 부담돼요", "잘 안 쓰게 돼요", "결과물이 마음에 안 들어요", "기타"];
  useEffect(() => {
    void fetch("/api/billing/me").then((res) => res.json()).then((data) => {
      if (data?.plan?.nextBillingAt) setUntil(dateLabel(data.plan.nextBillingAt));
    });
  }, []);
  return frame(
    <div style={{ background: "#FFFFFF", minHeight: 844, display: "flex", flexDirection: "column" }}>
      <header style={{ height: 56, borderBottom: "1px solid #E3E6EA", display: "flex", alignItems: "center", gap: 4, padding: "0 8px" }}>
        <a href="/billing" aria-label="요금제 관리로 돌아가기" style={{ width: 44, height: 44, display: "flex", alignItems: "center", justifyContent: "center" }}>{back}</a>
        <h1 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>구독 해지</h1>
      </header>
      <div style={{ padding: "24px 20px", display: "flex", flexDirection: "column", gap: 20, flexGrow: 1 }}>
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, lineHeight: 1.45 }}>해지하면 이렇게 돼요</h2>
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 14 }}>
          <li style={{ fontSize: 15, lineHeight: 1.6 }}><b>{until} 전날</b>까지는 요금제를 그대로 써요.</li>
          <li style={{ fontSize: 15, lineHeight: 1.6 }}>그 뒤로는 자동결제가 되지 않아요.</li>
          <li style={{ fontSize: 15, lineHeight: 1.6 }}>만든 글과 사진은 보관 기간 동안 남아 있어요. 그 안에 다시 가입하면 이어서 쓸 수 있어요.</li>
          <li style={{ fontSize: 15, lineHeight: 1.6 }}>남은 쇼츠 충전분 환불은 환불 정책을 따라요.</li>
        </ul>
        <fieldset style={{ margin: 0, border: "1px solid #E3E6EA", borderRadius: 16, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 4 }}>
          <legend style={{ fontSize: 14, fontWeight: 700, padding: "0 6px" }}>해지하는 이유 (선택)</legend>
          {reasons.map((item) => (
            <label key={item} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, minHeight: 40 }}>
              <input type="radio" name="why" checked={reason === item} onChange={() => setReason(item)} style={{ width: 18, height: 18, accentColor: "#0B6E8A" }} />{item}
            </label>
          ))}
        </fieldset>
        <div style={{ flexGrow: 1 }} />
        <a href="/billing" style={{ display: "block", textAlign: "center", background: "#0B6E8A", color: "#FFFFFF", textDecoration: "none", fontWeight: 800, fontSize: 16, borderRadius: 14, padding: 15 }}>계속 쓸게요</a>
        <button type="button" onClick={() => void fetch("/api/billing/cancel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason }) }).then(() => location.assign("/billing"))} style={{ display: "block", width: "100%", textAlign: "center", border: "1px solid #D5DAE0", background: "#FFFFFF", color: "#16181D", fontWeight: 700, fontSize: 16, borderRadius: 14, padding: 15 }}>해지할게요</button>
      </div>
    </div>,
  );
}
