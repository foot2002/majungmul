import { createFileRoute } from "@tanstack/react-router";
import { handlePartnerAdmin } from "@/server/cs-http";

export const Route = createFileRoute("/api/partners/admin")({
  server: {
    handlers: {
      GET: ({ request }) => handlePartnerAdmin(request),
      PATCH: ({ request }) => handlePartnerAdmin(request),
    },
  },
});
