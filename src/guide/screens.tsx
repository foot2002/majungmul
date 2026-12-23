import type { ReactNode } from "react";
import { usePublicV2 } from "@/site/ui-v2";
import "./guide.css";
import { GUIDE_CHANNELS, KAKAO_CHANNEL_URL, type GuideChannel, type GuideStep } from "./channels";
import { GuideClip } from "./media";
import { PublicFooter, PublicHeader } from "@/site/chrome";

const font = "'Noto Sans KR', sans-serif";
const link = { color: "var(--mj-teal)", fontWeight: 700, textDecoration: "underline" } as const;

const CHANNEL_ROW = [
  ["naver-blog", "네이버 블로그"],
  ["smartplace", "스마트플레이스"],
  ["instagram", "인스타그램"],
  ["threads", "스레드"],
  ["facebook", "페이스북"],
  ["youtube", "유튜브"],
] as const;

function GuideTabs({ current }: { current: "guide" | "accounts" }) {
  return (
    <nav className="mj-guide-tabs" aria-label="가이드 이동">
      <a href="/guide" aria-current={current === "guide" ? "page" : undefined}>사용법</a>
      <a href="/guide/accounts" aria-current={current === "accounts" ? "page" : undefined}>채널 만들기</a>
    </nav>
  );
}

function pageShell(children: ReactNode, current: "guide" | "accounts") {
  usePublicV2();
  return (
    <div className="mj-guide" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", background: "#F7F8FA", fontFamily: font, color: "#16181D", letterSpacing: "-0.01em" }}>
      <PublicHeader current={current} />
      <GuideTabs current={current} />
      {children}
    </div>
  );
}

function stepNum(n: number, color = "var(--mj-teal)") {
  return (
    <span style={{ flexShrink: 0, width: 26, height: 26, borderRadius: "50%", background: color, color: "#FFFFFF", fontSize: 13, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{n}</span>
  );
}

function makeSteps(steps: GuideStep[]) {
  return (
    <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 14 }}>
      {steps.map((step, index) => (
        <li key={step.title} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          {stepNum(index + 1)}
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <b style={{ fontSize: 16, lineHeight: 1.5 }}>{step.title}</b>
            {step.detail ? <span style={{ fontSize: 14, color: "#5B6270", lineHeight: 1.6 }}>{step.detail}</span> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function GuidePage() {
  return pageShell(
    <>
      <main id="guide" style={{ flexGrow: 1, width: "100%", boxSizing: "border-box", maxWidth: 1120, margin: "0 auto", padding: "56px 24px 72px", display: "flex", flexDirection: "column", gap: 64 }}>
        <section style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <span style={{ fontSize: 15, fontWeight: 800, color: "var(--mj-teal)" }}>사용법</span>
          <h1 style={{ margin: 0, fontSize: 40, lineHeight: 1.3, fontWeight: 800, letterSpacing: "-0.03em" }}>사진 한 장으로 홍보 끝,<br />이렇게 하시면 돼요</h1>
          <p style={{ margin: 0, fontSize: 18, color: "#5B6270", lineHeight: 1.7, maxWidth: 680 }}>처음 한 번만 가게 정보와 채널을 연결해 두세요. 그다음부터는 매일 4단계, 1~3분이면 블로그·인스타·쇼츠까지 올라가요.</p>
          <nav aria-label="이 페이지 안에서 이동" style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 6 }}>
            <a href="#once" style={{ background: "#FFFFFF", border: "1px solid #D5DAE0", borderRadius: 999, padding: "10px 16px", fontSize: 15, fontWeight: 700, color: "#16181D", textDecoration: "none" }}>① 처음 한 번만</a>
            <a href="#daily" style={{ background: "#FFFFFF", border: "1px solid #D5DAE0", borderRadius: 999, padding: "10px 16px", fontSize: 15, fontWeight: 700, color: "#16181D", textDecoration: "none" }}>② 매일 4단계</a>
            <a href="#after" style={{ background: "#FFFFFF", border: "1px solid #D5DAE0", borderRadius: 999, padding: "10px 16px", fontSize: 15, fontWeight: 700, color: "#16181D", textDecoration: "none" }}>③ 올린 다음</a>
            <a href="#help" style={{ background: "#FFFFFF", border: "1px solid #D5DAE0", borderRadius: 999, padding: "10px 16px", fontSize: 15, fontWeight: 700, color: "#16181D", textDecoration: "none" }}>④ 막힐 때</a>
          </nav>
        </section>

        <section id="once" aria-labelledby="once-h" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}><h2 id="once-h" style={{ margin: 0, fontSize: 28, fontWeight: 800 }}>① 처음 한 번만</h2><span style={{ fontSize: 15, color: "#5B6270" }}>약 10분 · 한 번 해 두면 계속 써요</span></div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
            <article style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 20, padding: 26, display: "flex", flexDirection: "column", gap: 12 }}>
              <span style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--mj-teal)", color: "#FFFFFF", fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>1</span>
              <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>무료로 시작하기</h3>
              <p style={{ margin: 0, fontSize: 15, color: "#3D434D", lineHeight: 1.7 }}>첫 화면의 <b>무료로 사용하기</b>를 누르면 가입 없이 바로 써 볼 수 있어요. 회원가입하면 쇼츠 영상도 2편 무료예요.</p>
            </article>
            <article style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 20, padding: 26, display: "flex", flexDirection: "column", gap: 12 }}>
              <span style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--mj-teal)", color: "#FFFFFF", fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>2</span>
              <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>우리 가게 정보 채우기</h3>
              <p style={{ margin: 0, fontSize: 15, color: "#3D434D", lineHeight: 1.7 }}>왼쪽 메뉴 <b>우리 가게</b>에서 업종, 가게 이름, 동네, 영업시간, 글 말투, 가게 특징, 대표 메뉴와 가격을 넣어요.</p>
              <p style={{ margin: 0, fontSize: 14, color: "#5B6270", lineHeight: 1.6 }}><b>메뉴판으로 채우기</b>를 누르면 메뉴판 사진으로 한 번에 들어가요. <b>우리 가게 자랑</b>을 2~3개 넣으면 글이 우리 가게답게 나와요.</p>
            </article>
            <article style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 20, padding: 26, display: "flex", flexDirection: "column", gap: 12 }}>
              <span style={{ width: 36, height: 36, borderRadius: "50%", background: "var(--mj-teal)", color: "#FFFFFF", fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>3</span>
              <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>채널 연결하기</h3>
              <p style={{ margin: 0, fontSize: 15, color: "#3D434D", lineHeight: 1.7 }}><b>우리 가게</b> 아래쪽 <b>채널 연결</b>에서 채널마다 <b>연결</b>을 눌러요. 인스타·스레드·페이스북·유튜브는 공식 로그인 화면에서 허용만 하면 돼요.</p>
              <a href="/guide/accounts" style={{ alignSelf: "flex-start", fontSize: 15, fontWeight: 700, textDecoration: "none", padding: "6px 0" }}>아직 계정이 없나요? 계정 만들기 가이드 →</a>
            </article>
          </div>
          <article style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 20, padding: 28, display: "flex", flexWrap: "wrap", gap: 28, alignItems: "center" }}>
            <div style={{ flex: "999 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: "var(--mj-teal)" }}>채널 연결 화면</span>
              <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>아래 메뉴 '우리 가게' → '채널 연결'에서 해요</h3>
              <ul style={{ margin: 0, paddingLeft: 20, fontSize: 15, color: "#3D434D", lineHeight: 1.8 }}>
                <li>채널마다 오른쪽 <b>연결</b>을 눌러요.</li>
                <li>인스타그램 · 유튜브 · 스레드 · 페이스북은 각 회사 로그인 화면이 열려요. 로그인하고 <b>허용</b>만 누르면 돼요.</li>
                <li>네이버 블로그는 글을 복사해서 직접 붙여 넣어요. 비밀번호는 받지 않아요.</li>
                <li>플레이스 소식은 <b>설정</b>을 눌러, 스마트플레이스에서 블로그를 연결했다고 표시해요.</li>
              </ul>
            </div>
            <figure style={{ flex: "0 1 280px", margin: 0, display: "flex", justifyContent: "center" }}><img src="/guide/img/still-connect.png" alt="우리 가게 화면의 채널 연결 목록: 네이버 블로그, 인스타그램, 유튜브 쇼츠, 스레드, 페이스북 페이지, 플레이스 소식과 각 연결 버튼" style={{ width: "100%", maxWidth: 280, height: "auto", display: "block" }} /></figure>
          </article>
        </section>

        <section id="daily" aria-labelledby="daily-h" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}><h2 id="daily-h" style={{ margin: 0, fontSize: 28, fontWeight: 800 }}>② 매일 4단계</h2><span style={{ fontSize: 15, color: "#5B6270" }}>휴대폰은 아래 가운데 <b>＋</b>, 컴퓨터는 왼쪽 <b>새 글 만들기</b>에서 시작해요</span></div>
          <DailyStep kicker="1단계 · 준비" title="사진 고르고, 무슨 이야기인지 정해요" clip="howto-1-photo" alt="사진 올리기 실제 화면: 아래 + 버튼, 사진 추가, 지금 촬영하기, 주제 고르기, 다음: 글 생성 순서로 누르는 모습" note={["#FFF6E5", "#6B4A00", "사진 설명에 사장님만 아는 한마디를 넣으면 글이 확 달라져요. 예: \"시럽을 사지 않고 매일 아침 직접 졸여요\""]}>
            <li><b>사진 추가</b>를 누르고 <b>지금 촬영하기</b>나 <b>앨범·파일에서 선택</b>. 최대 5장, 첫 장이 대표예요.</li>
            <li>주제를 고르거나 직접 적어요. 모르겠으면 <b>주제 추천받기</b>.</li>
            <li>여유 있으면 <b>더 알려주기</b>에서 누구에게, 왜 지금을 골라요. (선택)</li>
            <li><b>다음: 글 생성 →</b>을 눌러요.</li>
          </DailyStep>
          <DailyStep kicker="2단계 · 글 생성" title="채널별로 써진 글을 읽고, 필요한 곳만 고쳐요" clip="howto-2-edit" alt="글 확인하고 고치기 실제 화면: 네이버 블로그 탭을 눌러 글을 고쳐 쓰고 저장하기를 누르는 모습" note={["var(--mj-mint)", "var(--mj-deep)", "가격이나 영업시간이 가게 정보와 다르게 써지면, 올리기 전에 마중물ON이 먼저 고쳐 둬요."]}>
            <li>위쪽 채널 이름(네이버 블로그, 인스타그램 등)을 하나씩 눌러 글을 확인해요.</li>
            <li>고칠 곳은 <b>직접 수정</b>, 또는 <b>더 짧게</b> · <b>더 친근하게</b> · <b>우리 가게 이야기 더 넣기</b>를 눌러요.</li>
            <li>다 봤으면 <b>저장하기</b>. 안 올릴 채널은 <b>올리기</b> 체크를 풀어요.</li>
            <li><b>다음: 쇼츠 생성 →</b>을 눌러요.</li>
          </DailyStep>
          <DailyStep kicker="3단계 · 쇼츠 생성" title="15초 쇼츠 영상을 만들거나, 건너뛰어요" clip="howto-3-shorts" alt="쇼츠 만들기 실제 화면: 내레이션 쇼츠를 고르고 목소리를 바꾼 뒤 쇼츠 생성, 완성된 15초 쇼츠와 제목·자막 고치기">
            <li><b>내레이션 쇼츠</b>(사진 + AI 목소리 + 자막)나 <b>영상 쇼츠</b>(사진이 움직이는 영상) 중 하나를 골라요.</li>
            <li>쇼츠에 쓸 내용을 확인하고 <b>쇼츠 생성</b>을 눌러요. 남은 쇼츠에서 1편이 빠져요.</li>
            <li>오늘은 안 만들려면 <b>쇼츠 건너뛰기 →</b>.</li>
          </DailyStep>
          <DailyStep kicker="4단계 · 올리기" title="올릴 곳 → 올릴 시간 → 올리기" clip="howto-4-publish" alt="올리기 실제 화면: 채널 스위치를 켜고 올리기를 누르면 5개 채널 업로드 완료" note={["var(--mj-mint)", "var(--mj-deep)", "사장님이 올리기를 눌러야만 올라가요. 누르기 전에는 언제든 고치거나 지울 수 있어요."]}>
            <li><b>어디에 올릴까요?</b> 오른쪽 스위치를 켠(파란색) 채널에만 올라가요.</li>
            <li><b>언제 올릴까요?</b> 지금 · 추천 시간 · 하루 뒤 중에 골라요. 모르겠으면 추천 시간.</li>
            <li><b>선택한 채널에 올리기</b>를 누르면 끝이에요.</li>
          </DailyStep>
        </section>

        <section id="after" aria-labelledby="after-h" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <h2 id="after-h" style={{ margin: 0, fontSize: 28, fontWeight: 800 }}>③ 올린 다음</h2>
          <article style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 20, padding: 28, display: "flex", flexWrap: "wrap", gap: 28, alignItems: "center" }}>
            <div style={{ flex: "999 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
              <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>잘 올라갔는지는 '현황'에서 봐요</h3>
              <p style={{ margin: 0, fontSize: 15, color: "#3D434D", lineHeight: 1.8 }}>아래 메뉴 <b>현황</b>을 누르면 이번 주에 올린 글이 보여요. 글을 누르면 네이버 블로그, 인스타그램 같은 채널마다 예약됐는지, 올라갔는지 알려 줘요.</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: "1px solid #EEF0F2", paddingTop: 16 }}>
                <p style={{ margin: 0, fontSize: 15, color: "#3D434D", lineHeight: 1.7 }}><b>자료함</b> · 사진, 메뉴판, 손님 후기를 모아 두면 다음 글에 알아서 골라 써요.</p>
                <p style={{ margin: 0, fontSize: 15, color: "#3D434D", lineHeight: 1.7 }}><b>오늘의 질문</b> · '오늘' 화면의 질문에 30초만 답해 두면 그 답이 다음 글감이 돼요.</p>
              </div>
            </div>
            <GuideClip file="howto-5-status" alt="현황 확인 실제 화면: 현황 탭을 눌러 올린 글을 열고 채널별 예약·업로드 상태를 보는 모습" maxWidth={280} />
          </article>
        </section>

        <section id="help" aria-labelledby="help-h" className="faq" style={{ display: "flex", flexDirection: "column" }}>
          <h2 id="help-h" style={{ margin: "0 0 6px", fontSize: 28, fontWeight: 800 }}>④ 막힐 때</h2>
          <details style={{ borderBottom: "1px solid #E3E6EA" }}><summary>네이버 블로그 글은 어떻게 올리나요?</summary><p style={{ margin: "0 0 18px", color: "#3D434D", lineHeight: 1.7 }}>채널 연결에서 네이버 블로그를 연결하고 필요한 보안인증을 완료해 주세요. 올리기 화면에서 네이버 블로그 스위치를 켠 뒤 올리기를 누르면 게시를 진행해요.</p></details>
          <details style={{ borderBottom: "1px solid #E3E6EA" }}><summary>인스타그램이 연결되지 않아요</summary><p style={{ margin: "0 0 18px", color: "#3D434D", lineHeight: 1.7 }}>개인 계정은 연결할 수 없어요. 인스타그램에서 프로페셔널 계정으로 바꾼 뒤 다시 연결해 주세요. <a href="/guide/accounts/instagram" style={link}>바꾸는 방법 보기</a></p></details>
          <details style={{ borderBottom: "1px solid #E3E6EA" }}><summary>플레이스 소식에 글이 안 떠요</summary><p style={{ margin: "0 0 18px", color: "#3D434D", lineHeight: 1.7 }}>스마트플레이스에서 '블로그 새소식 연결'을 한 번 해 주셔야 해요. 연결하면 블로그 글이 하루 안에 소식에 떠요. <a href="/guide/accounts/smartplace" style={link}>연결 방법 보기</a></p></details>
          <details style={{ borderBottom: "1px solid #E3E6EA" }}><summary>유튜브 쇼츠가 비공개로 올라가요</summary><p style={{ margin: "0 0 18px", color: "#3D434D", lineHeight: 1.7 }}>마중물은 공개 게시를 요청하고 실제 공개 상태를 확인해요. YouTube에서 비공개로 제한하면 게시 완료로 표시하지 않아요. YouTube Studio에서 영상 상태를 확인하고 서비스 관리자에게 알려 주세요.</p></details>
          <details style={{ borderBottom: "1px solid #E3E6EA" }}><summary>남은 글·쇼츠 횟수는 어디서 보나요?</summary><p style={{ margin: "0 0 18px", color: "#3D434D", lineHeight: 1.7 }}><a href="/billing" style={link}>요금제 관리 화면</a>에서 오늘 남은 발행 횟수와 이번 달 남은 쇼츠를 볼 수 있어요.</p></details>
        </section>

        <section style={{ background: "var(--mj-teal)", borderRadius: 24, padding: "40px 32px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 20 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}><h2 style={{ margin: 0, fontSize: 26, fontWeight: 800, color: "#FFFFFF" }}>오늘 찍은 사진 한 장으로 시작해 보세요</h2><p style={{ margin: 0, fontSize: 16, color: "var(--mj-mint)" }}>그래도 어렵다면 카카오톡으로 물어보세요. 화면 보면서 같이 해 드려요.</p></div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <a href="/?mode=guest" style={{ background: "#FFFFFF", color: "var(--mj-teal)", textDecoration: "none", fontWeight: 800, fontSize: 16, borderRadius: 14, padding: "14px 22px" }}>무료로 사용하기</a>
            {KAKAO_CHANNEL_URL ? <a href={KAKAO_CHANNEL_URL} style={{ border: "1.5px solid #FFFFFF", color: "#FFFFFF", textDecoration: "none", fontWeight: 700, fontSize: 16, borderRadius: 14, padding: "13px 20px" }}>카카오톡 상담</a> : null}
          </div>
        </section>
      </main>
      <PublicFooter />
    </>,
    "guide",
  );
}

function DailyStep({ kicker, title, clip, alt, note, children }: { kicker: string; title: string; clip: string; alt: string; note?: [string, string, string]; children: ReactNode }) {
  return (
    <article style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 20, padding: 28, display: "flex", flexWrap: "wrap", gap: 28, alignItems: "center" }}>
      <div style={{ flex: "999 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <span style={{ fontSize: 14, fontWeight: 800, color: "var(--mj-teal)" }}>{kicker}</span>
        <h3 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>{title}</h3>
        <ol style={{ margin: 0, paddingLeft: 20, fontSize: 15, color: "#3D434D", lineHeight: 1.8 }}>{children}</ol>
        {note ? <p style={{ margin: 0, background: note[0], borderRadius: 12, padding: "12px 14px", fontSize: 14, color: note[1], lineHeight: 1.6 }}>{note[2]}</p> : null}
      </div>
      <GuideClip file={clip} alt={alt} maxWidth={280} />
    </article>
  );
}

export function AccountsPage() {
  return pageShell(
    <>
      <main style={{ flexGrow: 1, width: "100%", boxSizing: "border-box", maxWidth: 1120, margin: "0 auto", padding: "48px 24px 72px", display: "flex", flexDirection: "column", gap: 48 }}>
        <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <a href="/guide" style={{ fontSize: 15, fontWeight: 700, textDecoration: "none" }}>‹ 사용법으로</a>
          <h1 style={{ margin: 0, fontSize: 38, lineHeight: 1.3, fontWeight: 800, letterSpacing: "-0.03em" }}>채널 계정, 없으면 여기서 만들어요</h1>
          <p style={{ margin: 0, fontSize: 18, color: "#5B6270", lineHeight: 1.7, maxWidth: 720 }}>인스타·스레드·페이스북·유튜브는 공식 연결로 올리고, 블로그는 복사해서 붙여 넣어요. 아래 순서대로 만들고, 다 만들면 <b>우리 가게 → 채널 연결</b>에서 연결하세요. 이미 있는 계정은 연결만 하면 돼요.</p>
          <p style={{ margin: 0, fontSize: 14, color: "#5B6270" }}>각 회사의 메뉴 이름과 위치는 바뀔 수 있어요. 이 안내는 2026년 12월 기준이에요.</p>
        </section>
        <section aria-labelledby="order-h" style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 20, padding: 28, display: "flex", flexDirection: "column", gap: 18 }}>
          <h2 id="order-h" style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>이 순서로 만들면 편해요</h2>
          <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexWrap: "wrap", gap: 10, fontSize: 15, fontWeight: 700 }}>
            {["1 네이버 블로그", "2 스마트플레이스", "3 인스타그램", "4 스레드", "5 페이스북 페이지", "6 유튜브 채널"].map((item) => (
              <li key={item} style={{ background: "#EEF8FA", borderRadius: 999, padding: "10px 16px" }}>{item}</li>
            ))}
          </ol>
          <p style={{ margin: 0, fontSize: 15, color: "#3D434D", lineHeight: 1.7 }}>동네 손님은 네이버에서 가게를 찾아서 네이버가 먼저예요. 스레드는 인스타그램 계정만 있으면 1~2분이면 끝나요. 한 번에 다 안 만들어도 돼요. 있는 채널부터 연결해서 쓰세요.</p>
        </section>
        <section aria-label="채널별 가이드" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 20 }}>
          {GUIDE_CHANNELS.map((channel) => (
            <article key={channel.slug} style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 20, padding: 24, display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 12, background: channel.color, color: "#FFFFFF", fontWeight: 800, fontSize: channel.cardMarkSize, display: "flex", alignItems: "center", justifyContent: "center" }}>{channel.mark}</span>
                <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>{channel.cardTitle}</h3>
              </div>
              <p style={{ margin: 0, fontSize: 15, color: "#3D434D", lineHeight: 1.7 }}>{channel.cardBody}</p>
              <p style={{ margin: 0, fontSize: 14, color: "#5B6270" }}>{channel.cardTime}</p>
              <a href={`/guide/accounts/${channel.slug}`} style={{ marginTop: "auto", alignSelf: "flex-start", fontSize: 15, fontWeight: 700, textDecoration: "none", padding: "8px 0" }}>가이드 보기 →</a>
            </article>
          ))}
        </section>
        <section aria-labelledby="conn-h" style={{ background: "#FFFFFF", border: "1px solid #E3E6EA", borderRadius: 20, padding: 28, display: "flex", flexWrap: "wrap", gap: 28, alignItems: "center" }}>
          <div style={{ flex: "999 1 420px", minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
            <h2 id="conn-h" style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>다 만들었으면, 마중물ON에서 연결해요</h2>
            <ol style={{ margin: 0, paddingLeft: 20, fontSize: 15, color: "#3D434D", lineHeight: 1.8 }}>
              <li>마중물ON 아래 메뉴(컴퓨터는 왼쪽 메뉴)에서 <b>우리 가게</b>를 눌러요.</li>
              <li>아래로 내려 <b>채널 연결</b>을 펼쳐요.</li>
              <li>만든 채널 옆 <b>연결</b>을 누르고, 열리는 로그인 화면에서 <b>허용</b>.</li>
              <li>연결된 채널은 글 만들기 4단계에서 스위치로 골라 올려요.</li>
            </ol>
          </div>
          <figure style={{ flex: "0 1 280px", margin: 0, display: "flex", justifyContent: "center" }}><img src="/guide/img/still-connect.png" alt="우리 가게 화면의 채널 연결 목록: 네이버 블로그, 인스타그램, 유튜브 쇼츠, 스레드, 페이스북 페이지, 플레이스 소식과 각 연결 버튼" loading="lazy" decoding="async" style={{ width: "100%", maxWidth: 280, height: "auto", display: "block" }} /></figure>
        </section>
        <section aria-labelledby="pw-h" style={{ background: "#EEF8FA", border: "1px solid #C5E3EA", borderRadius: 20, padding: 28, display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 id="pw-h" style={{ margin: 0, fontSize: 20, fontWeight: 800, color: "#075A71" }}>비밀번호는 어떻게 되나요?</h2>
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 15, color: "var(--mj-deep)", lineHeight: 1.8 }}>
            <li><b>인스타그램 · 스레드 · 페이스북 · 유튜브:</b> 각 회사의 공식 로그인 화면에서 '허용'만 눌러요. 마중물ON은 비밀번호를 받지 않아요.</li>
            <li><b>네이버 블로그:</b> 글을 복사해서 직접 붙여 넣어요. 비밀번호는 받지 않아요.</li>
          </ul>
        </section>
      </main>
      <PublicFooter />
    </>,
    "accounts",
  );
}

export function ChannelGuide({ channel }: { channel: GuideChannel }) {
  usePublicV2();
  return (
    <div className="mj-guide" style={{ minHeight: "100vh", background: "#F7F8FA", fontFamily: font, color: "#16181D", letterSpacing: "-0.01em" }}>
      <PublicHeader current="accounts" />
      <div style={{ width: "100%", maxWidth: 640, margin: "0 auto", minHeight: "100vh", boxSizing: "border-box", background: "#FFFFFF", display: "flex", flexDirection: "column" }}>
        <nav className="mj-channel-row" aria-label="채널 가이드">
          {CHANNEL_ROW.map(([slug, label]) => (
            <a key={slug} href={`/guide/accounts/${slug}`} aria-current={channel.slug === slug ? "page" : undefined}>{label}</a>
          ))}
        </nav>
        <main style={{ padding: "8px 20px 28px", display: "flex", flexDirection: "column", gap: 24, flexGrow: 1 }}>
          <a href="/guide/accounts" style={{ alignSelf: "flex-start", minHeight: 44, display: "inline-flex", alignItems: "center", fontSize: 15, fontWeight: 700, color: "#16181D", textDecoration: "none" }}>‹ 채널 만들기</a>
          <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <span aria-hidden="true" style={{ width: 52, height: 52, borderRadius: 14, background: channel.color, color: "#FFFFFF", fontWeight: 800, fontSize: 20, display: "flex", alignItems: "center", justifyContent: "center" }}>{channel.mark}</span>
            <h1 style={{ margin: 0, fontSize: 26, lineHeight: 1.35, fontWeight: 800 }}>{channel.title}</h1>
            <p style={{ margin: 0, fontSize: 14, color: "#5B6270", lineHeight: 1.6 }}>{channel.time}</p>
            <p style={{ margin: 0, fontSize: 15, color: "#3D434D", lineHeight: 1.7 }}>{channel.intro}</p>
          </section>
          <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>만들기</h2>
            <GuideClip file={channel.clip} alt={channel.clipAlt} maxWidth={300} eager caption />
            {makeSteps(channel.steps)}
          </section>
          {channel.extra ? (
            <section style={{ background: "#F0F7F2", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#14532D" }}>{channel.extra.title}</h2>
              <GuideClip file={channel.extra.clip} alt={channel.extra.clipAlt} maxWidth={300} caption />
              <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 10 }}>
                {channel.extra.steps.map((step, index) => (
                  <li key={step} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                    {stepNum(index + 1, "#1E7A4C")}
                    <span style={{ fontSize: 15, lineHeight: 1.6 }}>{step}</span>
                  </li>
                ))}
              </ol>
              <p style={{ margin: 0, fontSize: 13, color: "#3D5A47", lineHeight: 1.6 }}>{channel.extra.note}</p>
            </section>
          ) : null}
          {channel.note ? <p style={{ margin: 0, background: "#FFF6E5", borderRadius: 12, padding: "14px 16px", fontSize: 14, color: "#6B4A00", lineHeight: 1.6 }}>{channel.note}</p> : null}
          <section style={{ background: "#EEF8FA", border: "1px solid #C5E3EA", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: "#075A71" }}>마중물ON에 연결하기</h2>
            <img src={channel.rowImage} alt={channel.rowAlt} width={316} height={72} loading="lazy" decoding="async" style={{ width: "100%", maxWidth: 316, height: "auto", display: "block", borderRadius: 12 }} />
            <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 10 }}>
              {channel.connect.map((step, index) => (
                <li key={step} style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                  {stepNum(index + 1, "#075A71")}
                  <span style={{ fontSize: 15, lineHeight: 1.6, color: "var(--mj-deep)" }}>{step}</span>
                </li>
              ))}
            </ol>
          </section>
          <section style={{ display: "flex", flexDirection: "column" }}>
            <h2 style={{ margin: "0 0 2px", fontSize: 18, fontWeight: 800 }}>막히면</h2>
            <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
              {channel.troubles.map((item) => (
                <li key={item.title} style={{ display: "flex", flexDirection: "column", gap: 2, padding: "12px 0", borderBottom: "1px solid #EEF0F2" }}>
                  <b style={{ fontSize: 15 }}>{item.title}</b>
                  <span style={{ fontSize: 14, color: "#5B6270", lineHeight: 1.6 }}>{item.detail}</span>
                </li>
              ))}
            </ul>
          </section>
          <a href={channel.nextHref} style={{ marginTop: "auto", display: "block", textAlign: "center", background: "var(--mj-teal)", color: "#FFFFFF", textDecoration: "none", fontWeight: 800, fontSize: 16, borderRadius: 14, padding: 15 }}>{channel.nextLabel}</a>
        </main>
      </div>
    </div>
  );
}
