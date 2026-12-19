import { createFileRoute } from "@tanstack/react-router";
import { handleSupportInquiries } from "@/server/support-http";

export const Route = createFileRoute("/api/support/inquiries")({
  server: {
    handlers: {
      GET: ({ request }) => handleSupportInquiries(request),
      POST: ({ request }) => handleSupportInquiries(request),
      PATCH: ({ request }) => handleSupportInquiries(request),
    },
  },
});
