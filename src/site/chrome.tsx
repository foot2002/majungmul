import { useEffect, useState } from "react";
import { KAKAO_CHANNEL_URL } from "@/guide/channels";
import { installPublicHeader, publicHeaderMarkup, type HeaderCurrent } from "./header";

export function PublicHeader({ current }: { current: HeaderCurrent }) {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    installPublicHeader();
    let stop = false;
    fetch("/api/auth/me", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => {
        if (!stop && data?.user) setSignedIn(true);
      })
      .catch(() => undefined);
    return () => {
      stop = true;
    };
  }, []);
  return (
    <div
      style={{ display: "contents" }}
      dangerouslySetInnerHTML={{ __html: publicHeaderMarkup({ current, signedIn }) }}
    />
  );
}

export function PublicFooter() {
  return (
    <footer style={{ background: "var(--mj-deep)", color: "#CFE3E8" }}>
      <div style={{ maxWidth: 1120, margin: "0 auto", padding: "36px 24px", display: "flex", flexDirection: "column", gap: 14, fontSize: 13, lineHeight: 1.8 }}>
        <img src="/brand/logo-horizontal-dark.svg" alt="마중물ON" style={{ height: 30, width: "auto", alignSelf: "flex-start" }} />
        <nav style={{ display: "flex", flexWrap: "wrap", gap: 18, fontWeight: 700 }}>
          <a href="/guide" style={{ color: "#FFFFFF", textDecoration: "none" }}>사용법</a>
          <a href="/guide/accounts" style={{ color: "#FFFFFF", textDecoration: "none" }}>채널 만들기</a>
          <a href="/pricing" style={{ color: "#FFFFFF", textDecoration: "none" }}>요금제</a>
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
