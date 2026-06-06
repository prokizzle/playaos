import type { DbSchema } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

export interface UpdateOrgInput {
  name?: string;
  logoUrl?: string | null;
  tagline?: string | null;
  description?: string | null;
  settings?: Record<string, unknown> | null;
  features?: Record<string, unknown> | null;
}

export async function updateOrg(
  client: PostgresJsDatabase<DbSchema>,
  orgId: string,
  input: UpdateOrgInput,
): Promise<{ orgId: string }> {
  const existing = await client.query.organizations.findFirst({
    columns: { id: true },
    where: eq(organizations.id, orgId),
  });
  if (!existing) throw new Error("Organization not found");

  const [updated] = await client
    .update(organizations)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
      ...(input.tagline !== undefined ? { tagline: input.tagline } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.settings !== undefined ? { settings: input.settings } : {}),
      ...(input.features !== undefined ? { features: input.features } : {}),
    })
    .where(eq(organizations.id, orgId))
    .returning({ id: organizations.id });

  if (!updated) throw new Error("Failed to update organization");
  return { orgId: updated.id };
}
