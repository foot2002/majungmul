import { createFileRoute } from "@tanstack/react-router";
import { handleSupportSession } from "@/server/support-http";

export const Route = createFileRoute("/api/support/session")({
  server: {
    handlers: {
      GET: ({ request }) => handleSupportSession(request),
    },
  },
});
