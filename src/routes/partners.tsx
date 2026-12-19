import { createFileRoute } from "@tanstack/react-router";
import { PublicFooter, PublicHeader } from "@/site/chrome";

export const Route = createFileRoute("/partners")({
  head: () => ({ meta: [{ title: "제휴·총판 문의 · 마중물ON" }] }),
  component: PartnersPage,
});

function PartnersPage() {
  return (
    <div className="mj-help">
      <PublicHeader current="home" />
      <main className="mj-help-main">
        <h1>제휴·총판 문의</h1>
        <p>제휴·총판 문의 화면은 아직 열리지 않았어요. 전화 02-558-5144 또는 customer@wiseinc.co.kr 로 연락해 주세요.</p>
      </main>
      <PublicFooter />
    </div>
  );
}
