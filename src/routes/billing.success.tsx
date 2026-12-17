import { createFileRoute } from "@tanstack/react-router";
import { SuccessPage } from "@/billing/screens";

export const Route = createFileRoute("/billing/success")({
  head: () => ({ meta: [{ title: "결제 완료 · 마중물ON" }] }),
  component: SuccessPage,
});
