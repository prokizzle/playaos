import { dbAdmin, organizations } from "@playa-os/db";
import { eq } from "drizzle-orm";

export interface BrandingProps {
  orgId: string;
  name: string;
  logoUrl: string | null;
  primaryColor: string | null;
  legalCopy: string | null;
  showPoweredBy: boolean;
}

// Slug → branding lookup. Pre-auth (we don't know the user yet), so this
// reads via dbAdmin rather than dbRls. Returns null on unknown slug; the
// camp layout converts that to a 404.
export async function getBrandingForSlug(slug: string): Promise<BrandingProps | null> {
  const row = await dbAdmin.query.organizations.findFirst({
    columns: {
      id: true,
      name: true,
      authLogoUrl: true,
      authPrimaryColor: true,
      authLegalCopy: true,
      authShowPoweredBy: true,
    },
    where: eq(organizations.slug, slug),
  });
  if (!row) return null;
  return {
    orgId: row.id,
    name: row.name,
    logoUrl: row.authLogoUrl,
    primaryColor: row.authPrimaryColor,
    legalCopy: row.authLegalCopy,
    showPoweredBy: row.authShowPoweredBy ?? true,
  };
}
