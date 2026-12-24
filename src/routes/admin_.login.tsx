import { createFileRoute } from "@tanstack/react-router";
import { AdminLoginPage } from "@/site/admin-auth";

// Trailing underscore keeps /admin/login outside the authenticated dashboard layout.
export const Route = createFileRoute("/admin_/login")({
  head: () => ({ meta: [{ title: "관리자 로그인 | 마중물ON" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: AdminLoginPage,
});
