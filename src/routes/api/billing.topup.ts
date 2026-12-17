import { createFileRoute } from "@tanstack/react-router";
import { billingTopup } from "@/server/billing-http";

export const Route = createFileRoute("/api/billing/topup")({
  server: { handlers: { POST: async ({ request }) => billingTopup(request) } },
});
