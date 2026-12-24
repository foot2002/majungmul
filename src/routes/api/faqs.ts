import { createFileRoute } from "@tanstack/react-router";
import { handleFaqs } from "@/server/cs-http";

export const Route = createFileRoute("/api/faqs")({
  server: { handlers: { GET: ({ request }) => handleFaqs(request) } },
});
