import { createFileRoute } from "@tanstack/react-router";
import { handleSupportAdmin } from "@/server/support-http";

export const Route = createFileRoute("/api/support/admin")({
  server: {
    handlers: {
      GET: ({ request }) => handleSupportAdmin(request),
      PATCH: ({ request }) => handleSupportAdmin(request),
    },
  },
});
