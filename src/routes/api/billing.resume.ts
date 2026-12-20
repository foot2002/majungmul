import { createFileRoute } from "@tanstack/react-router";
import { billingResume } from "@/server/billing-http";

export const Route = createFileRoute("/api/billing/resume")({
  server: { handlers: { POST: async ({ request }) => billingResume(request) } },
});
