import { createFileRoute } from "@tanstack/react-router";
import { handleAdminLogin, handleAdminLogout, handleAdminSession } from "@/server/admin-auth";

export const Route = createFileRoute("/api/auth/admin")({
  server: {
    handlers: {
      GET: ({ request }) => handleAdminSession(request),
      POST: ({ request }) => handleAdminLogin(request),
      DELETE: ({ request }) => handleAdminLogout(request),
    },
  },
});
