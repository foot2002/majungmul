import { KAKAO_CHANNEL_URL } from "@/guide/channels";

export function PublicHeader({ current }: { current: "guide" | "pricing" }) {
  const guideOn = current === "guide";
  return (
    <header style={{ background: "#FFFFFF", borderBottom: "1px solid #E3E6EA" }}>
      <div style={{ maxWidth: 1120, margin: "0 auto", padding: "14px 24px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <a href="/" aria-label="마중물ON 첫 페이지"><img src="/brand/logo-horizontal.svg" alt="마중물ON" style={{ height: 38, width: "auto", display: "block" }} /></a>
        <nav style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 22, fontSize: 15, fontWeight: 500 }}>
          <a href="/guide" style={{ color: guideOn ? "var(--mj-teal)" : "#3D434D", textDecoration: "none", fontWeight: guideOn ? 700 : 500 }}>사용법</a>
          <a href="/pricing" style={{ color: guideOn ? "#3D434D" : "var(--mj-teal)", textDecoration: "none", fontWeight: guideOn ? 500 : 700 }}>요금제</a>
          <a href="/?view=login" style={{ color: "#3D434D", textDecoration: "none" }}>로그인</a>
          <a href="/?view=signup" style={{ background: "var(--mj-teal)", color: "#FFFFFF", textDecoration: "none", fontWeight: 700, borderRadius: 12, padding: "11px 18px" }}>무료로 시작</a>
        </nav>
      </div>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer style={{ background: "var(--mj-deep)", color: "#CFE3E8" }}>
      <div style={{ maxWidth: 1120, margin: "0 auto", padding: "36px 24px", display: "flex", flexDirection: "column", gap: 14, fontSize: 13, lineHeight: 1.8 }}>
        <img src="/brand/logo-horizontal-dark.svg" alt="마중물ON" style={{ height: 30, width: "auto", alignSelf: "flex-start" }} />
        <nav style={{ display: "flex", flexWrap: "wrap", gap: 18, fontWeight: 700 }}>
          <a href="#terms" style={{ color: "#FFFFFF", textDecoration: "none" }}>이용약관</a>
          <a href="#privacy" style={{ color: "#FFFFFF", textDecoration: "none" }}>개인정보처리방침</a>
          <a href="#refund" style={{ color: "#FFFFFF", textDecoration: "none" }}>환불정책</a>
          {KAKAO_CHANNEL_URL ? <a href={KAKAO_CHANNEL_URL} style={{ color: "#FFFFFF", textDecoration: "none" }}>고객센터 (카카오톡)</a> : null}
        </nav>
        <p style={{ margin: 0 }}>상호 [상호명] · 대표 [대표자] · 사업자등록번호 [000-00-00000] · 통신판매업 신고 [제0000-지역-0000호]<br />주소 [사업장 주소] · 고객센터 [전화번호] · [이메일]</p>
      </div>
    </footer>
  );
}
