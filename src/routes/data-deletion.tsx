import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/site/legal-pages";

export const Route = createFileRoute("/data-deletion")({
  head: () => ({
    meta: [
      { title: "사용자 데이터 삭제 · 마중물ON" },
      {
        name: "description",
        content:
          "마중물ON 계정, 사진·숏츠, SNS 연결 정보의 삭제 요청 방법과 처리 범위를 안내합니다.",
      },
    ],
  }),
  component: () => <LegalPage kind="data-deletion" />,
});
