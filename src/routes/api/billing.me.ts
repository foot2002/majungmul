import { createFileRoute } from "@tanstack/react-router";
import { billingMe } from "@/server/billing-http";

export const Route = createFileRoute("/api/billing/me")({
  server: { handlers: { GET: async ({ request }) => billingMe(request) } },
});
