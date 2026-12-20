import { createFileRoute } from "@tanstack/react-router";
import { billingIntent } from "@/server/billing-http";

export const Route = createFileRoute("/api/billing/intent")({
  server: { handlers: { POST: async ({ request }) => billingIntent(request) } },
});
