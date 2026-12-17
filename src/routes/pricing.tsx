import { createFileRoute } from "@tanstack/react-router";
import { PricingPage } from "@/billing/screens";

export const Route = createFileRoute("/pricing")({
  head: () => ({ meta: [{ title: "마중물ON 요금제" }] }),
  component: PricingPage,
});
