import { createFileRoute } from "@tanstack/react-router";
import { FailPage } from "@/billing/screens";

export const Route = createFileRoute("/billing/fail")({
  head: () => ({ meta: [{ title: "결제 실패 · 마중물ON" }] }),
  component: FailPage,
});
