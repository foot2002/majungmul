import { createFileRoute } from "@tanstack/react-router";
import { AccountsPage } from "@/guide/screens";

export const Route = createFileRoute("/guide/accounts/")({
  head: () => ({
    meta: [
      { title: "계정 만들기 가이드 · 마중물ON" },
      { name: "description", content: "인스타·스레드·페이스북·유튜브는 공식 연결로 올리고, 블로그는 복사해서 붙여 넣어요." },
    ],
  }),
  component: AccountsPage,
});
