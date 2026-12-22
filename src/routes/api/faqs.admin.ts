import { createFileRoute } from "@tanstack/react-router";
import { handleFaqAdmin } from "@/server/cs-http";

export const Route = createFileRoute("/api/faqs/admin")({
  server: {
    handlers: {
      GET: ({ request }) => handleFaqAdmin(request),
      POST: ({ request }) => handleFaqAdmin(request),
    },
  },
});
