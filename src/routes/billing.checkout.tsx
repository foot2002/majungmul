import { createFileRoute } from "@tanstack/react-router";
import { CheckoutPage } from "@/billing/screens";

export const Route = createFileRoute("/billing/checkout")({
  validateSearch: (search: Record<string, unknown>) => ({
    plan: typeof search["plan"] === "string" ? search["plan"] : "basic",
    pay: typeof search["pay"] === "string" ? search["pay"] : "",
  }),
  head: () => ({ meta: [{ title: "결제하기 · 마중물ON" }] }),
  component: function BillingCheckoutRoute() {
    const search = Route.useSearch();
    return <CheckoutPage plan={search.plan} pay={search.pay} />;
  },
});
