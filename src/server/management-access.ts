import { isAdminGrade } from "./auth";
import { isSupportAdmin } from "./support";

/** Full administrators can manage support; the email allowlist grants support access only. */
export function managementAccess(user: { grade?: string; email?: string | null } | null | undefined) {
  if (!user) return null;
  if (isAdminGrade(user.grade)) return "admin" as const;
  return isSupportAdmin(user.email) ? "support" as const : null;
}
