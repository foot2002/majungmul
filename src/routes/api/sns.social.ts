import { createFileRoute } from "@tanstack/react-router";
import { handleRemoteSocial } from "@/server/sns-remote";

export const Route = createFileRoute("/api/sns/social")({
  server: {
    handlers: {
      GET: ({ request }) => handleRemoteSocial(request),
      POST: ({ request }) => handleRemoteSocial(request),
      DELETE: ({ request }) => handleRemoteSocial(request),
    },
  },
});
