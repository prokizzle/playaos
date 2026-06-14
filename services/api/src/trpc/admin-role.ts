import type { Role } from "@playa-os/shared";
import { ADMIN_ROLES } from "@playa-os/shared";

export function isAdminRole(role: string | null | undefined): role is Role {
  return role != null && ADMIN_ROLES.includes(role as Role);
}
