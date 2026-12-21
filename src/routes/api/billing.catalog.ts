import { createFileRoute } from "@tanstack/react-router";
import { billingCatalog } from "@/server/billing-http";

export const Route = createFileRoute("/api/billing/catalog")({
  server: { handlers: { GET: async () => billingCatalog() } },
});
