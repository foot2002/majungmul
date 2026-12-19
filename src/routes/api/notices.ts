import { createFileRoute } from "@tanstack/react-router";
import { handleNotices } from "@/server/cs-http";

export const Route = createFileRoute("/api/notices")({
  server: { handlers: { GET: ({ request }) => handleNotices(request) } },
});
