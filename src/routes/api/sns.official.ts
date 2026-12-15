import { createFileRoute } from "@tanstack/react-router";
import { handleOfficialSocial } from "@/server/official-social/service";

export const Route = createFileRoute("/api/sns/official")({
  server: {
    handlers: {
      GET: ({ request }) => handleOfficialSocial(request),
      POST: ({ request }) => handleOfficialSocial(request),
    },
  },
});
