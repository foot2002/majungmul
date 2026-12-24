import { createFileRoute } from "@tanstack/react-router";
import { handlePasswordLogin } from "@/server/auth-login";

export const Route = createFileRoute("/api/auth/login")({
  server: { handlers: { POST: ({ request }) => handlePasswordLogin(request) } },
});
