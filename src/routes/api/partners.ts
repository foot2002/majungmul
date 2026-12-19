import { createFileRoute } from "@tanstack/react-router";
import { handlePartners } from "@/server/cs-http";

export const Route = createFileRoute("/api/partners")({
  server: { handlers: { POST: ({ request }) => handlePartners(request) } },
});
