import { createFileRoute } from "@tanstack/react-router";
import { AccountsPage } from "@/guide/screens";

export const Route = createFileRoute("/guide/accounts/")({
  head: () => ({
    meta: [
      { title: "계정 만들기 가이드 · 마중물ON" },
      { name: "description", content: "마중물ON은 사장님 계정에 대신 올려 드려요. 아래 순서대로 만들고, 다 만들면 우리 가게 → 채널 연결에서 연결하세요." },
    ],
  }),
  component: AccountsPage,
});
