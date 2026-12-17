import { createFileRoute } from "@tanstack/react-router";
import { CancelPage } from "@/billing/screens";

export const Route = createFileRoute("/billing/cancel")({
  head: () => ({ meta: [{ title: "구독 해지 · 마중물ON" }] }),
  component: CancelPage,
});