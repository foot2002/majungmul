import { createFileRoute } from "@tanstack/react-router";
import { handleRemoteNaver } from "@/server/sns-remote";

export const Route = createFileRoute("/api/sns/naver")({
  server: {
    handlers: {
      GET: ({ request }) => handleRemoteNaver(request),
      POST: ({ request }) => handleRemoteNaver(request),
      DELETE: ({ request }) => handleRemoteNaver(request),
    },
  },
});
