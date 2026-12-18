import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/site/legal-pages";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "이용약관 · 마중물ON" },
      {
        name: "description",
        content:
          "마중물ON의 서비스 이용, AI 콘텐츠, SNS 게시, 결제·환불과 이용 종료 조건을 안내합니다.",
      },
    ],
  }),
  component: () => <LegalPage kind="terms" />,
});
