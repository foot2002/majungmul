import { createFileRoute } from "@tanstack/react-router";
import { billingCancel } from "@/server/billing-http";

export const Route = createFileRoute("/api/billing/cancel")({
  server: { handlers: { POST: async ({ request }) => billingCancel(request) } },
});
