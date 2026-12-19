import { createFileRoute } from "@tanstack/react-router";
import { PartnersPage } from "@/site/partners-page";

export const Route = createFileRoute("/partners")({
  head: () => ({ meta: [{ title: "제휴·총판 문의 · 마중물ON" }] }),
  component: PartnersPage,
});
