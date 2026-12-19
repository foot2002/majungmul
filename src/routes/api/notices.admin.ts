import { createFileRoute } from "@tanstack/react-router";
import { handleNoticeAdmin } from "@/server/cs-http";

export const Route = createFileRoute("/api/notices/admin")({
  server: {
    handlers: {
      GET: ({ request }) => handleNoticeAdmin(request),
      POST: ({ request }) => handleNoticeAdmin(request),
    },
  },
});
