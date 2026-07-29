import { normalizeAdminRoles } from "@playa-os/auth";

interface AccountRow {
  id: string;
  email: string | null;
  name: string | null;
  firstName: string;
  lastName: string;
  role: string | null;
  adminRoles: unknown;
  isDeveloper: boolean | null;
  status: string | null;
  invitedAt: string | null;
  createdAt: string | null;
}

export function presentAccount(row: AccountRow) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    firstName: row.firstName,
    lastName: row.lastName,
    role: row.role,
    adminRoles: normalizeAdminRoles(row.adminRoles),
    isDeveloper: row.isDeveloper,
    status: row.status,
    invitedAt: row.invitedAt,
    createdAt: row.createdAt,
  };
}
