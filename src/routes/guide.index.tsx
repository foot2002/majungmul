import { createFileRoute } from "@tanstack/react-router";
import { GuidePage } from "@/guide/screens";

export const Route = createFileRoute("/guide/")({
  head: () => ({
    meta: [
      { title: "마중물ON 사용법" },
      { name: "description", content: "처음 한 번만 가게 정보와 채널을 연결해 두세요. 그다음부터는 매일 4단계, 1~3분이면 블로그·인스타·쇼츠까지 올라가요." },
    ],
  }),
  component: GuidePage,
});
