import { isAdminRole as sharedIsAdminRole } from "@playa-os/shared";

export function isAdminRole(role: string | null | undefined): role is "admin" | "super_admin" {
  return sharedIsAdminRole(role);
}
