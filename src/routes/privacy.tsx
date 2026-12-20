import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/site/legal-pages";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "개인정보처리방침 · 마중물ON" },
      {
        name: "description",
        content: "마중물ON의 개인정보 처리 목적, 수집 항목, 보관·삭제 및 이용자 권리 안내입니다.",
      },
    ],
  }),
  component: () => <LegalPage kind="privacy" />,
});
