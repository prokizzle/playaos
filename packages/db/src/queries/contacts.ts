import { and, asc, eq, ilike, or, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { profiles } from "../schema/schema";
import { escapeLikePattern, memberNameSearch } from "./member-name-search";

type ContactFilters = {
  role?: "applicant" | "member" | "admin" | "super_admin";
  status?: string;
  /** Free-text match against name or email. */
  search?: string;
  /** Max rows to return (pagination, default 50, max 100). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

type ContactSort = "name" | "email";

/**
 * List members as a filterable contact directory.
 *
 * Reuses the `profiles` table (members) — there is no separate contacts
 * table. Returns only contact-directory columns. Always org-scoped.
 *
 * Aspirational fields from PLA-742 (preferred contact method, last contacted
 * date, comms opt-in flags) have no backing column on `profiles` and are
 * intentionally omitted — adding them would require a schema migration.
 */
export async function listContacts(
  orgId: string,
  filters: ContactFilters = {},
  sort: ContactSort = "name",
): Promise<
  Array<{
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    role: string | null;
    status: string | null;
  }>
> {
  const conditions: SQL[] = [eq(profiles.orgId, orgId)];

  if (filters.role) {
    conditions.push(eq(profiles.role, filters.role));
  }
  if (filters.status) {
    conditions.push(eq(profiles.status, filters.status));
  }
  const search = filters.search?.trim();
  if (search) {
    const term = `%${escapeLikePattern(search)}%`;
    conditions.push(or(memberNameSearch(profiles.name, search), ilike(profiles.email, term)) as SQL);
  }

  return dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      phone: profiles.phone,
      role: profiles.role,
      status: profiles.status,
    })
    .from(profiles)
    .where(and(...conditions))
    .orderBy(sort === "email" ? asc(profiles.email) : asc(profiles.name))
    .limit(filters.limit ?? 50)
    .offset(filters.offset ?? 0);
}
