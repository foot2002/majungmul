import { createFileRoute } from "@tanstack/react-router";
import { PublicFooter, PublicHeader } from "@/site/chrome";

export const Route = createFileRoute("/notice")({
  head: () => ({ meta: [{ title: "공지사항 · 마중물ON" }] }),
  component: NoticePage,
});

function NoticePage() {
  return (
    <div className="mj-help">
      <PublicHeader current="home" />
      <main className="mj-help-main">
        <h1>공지사항</h1>
        <p>아직 올라온 공지가 없어요.</p>
      </main>
      <PublicFooter />
    </div>
  );
}
