import { createFileRoute } from "@tanstack/react-router";
import { billingChange } from "@/server/billing-http";

export const Route = createFileRoute("/api/billing/change-plan")({
  server: { handlers: { POST: async ({ request }) => billingChange(request) } },
});
