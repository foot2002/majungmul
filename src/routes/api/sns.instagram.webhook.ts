import { createFileRoute } from "@tanstack/react-router";
import { handleInstagramWebhook } from "@/server/official-social/instagram-webhook";

export const Route = createFileRoute("/api/sns/instagram/webhook")({
  server: {
    handlers: {
      GET: ({ request }) => handleInstagramWebhook(request),
      POST: ({ request }) => handleInstagramWebhook(request),
      ANY: ({ request }) => handleInstagramWebhook(request),
    },
  },
});
