import { createFileRoute } from "@tanstack/react-router";
import { handleSupportPhotos } from "@/server/support-http";

export const Route = createFileRoute("/api/support/photos")({
  server: {
    handlers: {
      GET: ({ request }) => handleSupportPhotos(request),
      POST: ({ request }) => handleSupportPhotos(request),
    },
  },
});
