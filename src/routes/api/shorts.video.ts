import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/shorts/video")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { downloadShortsVideo } = await import("@/lib/ai/replicate-shorts.server");
        return downloadShortsVideo(request);
      },
    },
  },
});
