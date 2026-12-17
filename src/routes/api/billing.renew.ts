import { createFileRoute } from "@tanstack/react-router";
import { billingRenew } from "@/server/billing-http";

export const Route = createFileRoute("/api/billing/renew")({
  server: { handlers: { POST: async ({ request }) => billingRenew(request) } },
});
