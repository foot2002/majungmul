import { createFileRoute } from "@tanstack/react-router";
import { billingConfirm } from "@/server/billing-http";

export const Route = createFileRoute("/api/billing/confirm")({
  server: { handlers: { POST: async ({ request }) => billingConfirm(request) } },
});
