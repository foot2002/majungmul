import { createFileRoute } from "@tanstack/react-router";
import { adminPayments } from "@/server/billing-http";

export const Route = createFileRoute("/api/admin/payments")({
  server: {
    handlers: {
      GET: async ({ request }) => adminPayments(request),
      POST: async ({ request }) => adminPayments(request),
    },
  },
});
