import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/shorts/video")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleShortsJob } = await import("@/server/shorts-job-api");
        return handleShortsJob(request);
      },
      GET: async ({ request }) => {
        const { downloadShortsVideo } = await import("@/lib/ai/replicate-shorts.server");
        return downloadShortsVideo(request);
      },
    },
  },
});
