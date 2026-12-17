import { createFileRoute } from "@tanstack/react-router";
import { CheckoutPage } from "@/billing/screens";

export const Route = createFileRoute("/billing/checkout")({
  head: () => ({ meta: [{ title: "결제하기 · 마중물ON" }] }),
  component: CheckoutPage,
});
