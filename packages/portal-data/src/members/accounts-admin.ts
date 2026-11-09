import { dbAdmin } from "@playa-os/db/client";
import { sql } from "drizzle-orm";

import { deleteProfiles } from "./accounts-delete-profiles";
import { detectDuplicates } from "./accounts-detect-duplicates";
import { dismissDuplicate } from "./accounts-dismiss-duplicate";
import { getNeedsAttention } from "./accounts-get-needs-attention";
import { getOrphans } from "./accounts-get-orphans";
import { mergeCampProfiles } from "./accounts-merge";
import { type PromoteScope, promoteToActive } from "./accounts-promote-to-active";

export type AccountOperation =
  | { action: "promote"; profileIds: string[]; scope: PromoteScope }
  | { action: "dismiss"; profileIdA: string; profileIdB: string }
  | { action: "delete"; profileIds: string[] }
  | { action: "merge"; primaryId: string; duplicateId: string };
export async function getAdminAccounts(orgId: string) {
  const [duplicates, needsAttention, orphans] = await Promise.all([
    detectDuplicates(orgId),
    getNeedsAttention(orgId),
    getOrphans(orgId),
  ]);
  const ids = [
    ...new Set([
      ...duplicates.flatMap((group) => group.profiles.map((profile) => profile.id)),
      ...needsAttention.map((profile) => profile.id),
    ]),
  ];
  // auth metadata is only joined through tenant-scoped profiles, never via an asserted account id.
  const metadata = ids.length
    ? await dbAdmin.execute<{
        id: string;
        provider: string | null;
        last_sign_in: string | null;
        camp_year_count: number;
      }>(sql`
    select p.id, u.raw_app_meta_data->>'provider' as provider, u.last_sign_in_at::text as last_sign_in,
    (select count(*)::int from public.member_camp_years c where c.org_id = ${orgId} and c.user_id = p.id) as camp_year_count
    from public.profiles p left join auth.users u on u.id = p.supabase_user_id
    where p.org_id = ${orgId} and p.id in ${sql`(${sql.join(
      ids.map((id) => sql`${id}::uuid`),
      sql`,`,
    )})`}
  `)
    : [];
  const byId = new Map(metadata.map((row) => [row.id, row]));
  const auth = (id: string) => ({
    provider: byId.get(id)?.provider ?? null,
    lastSignIn: byId.get(id)?.last_sign_in ?? null,
  });
  return {
    duplicates: duplicates.map((group) => ({
      ...group,
      profiles: group.profiles.map((profile) => ({
        ...profile,
        ...auth(profile.id),
        campYearCount: byId.get(profile.id)?.camp_year_count ?? 0,
      })),
    })),
    needsAttention: needsAttention.map((profile) => ({ ...profile, ...auth(profile.id) })),
    orphans: orphans.map((profile) => ({ ...profile, provider: null })),
  };
}
export async function operateAdminAccounts(orgId: string, actorId: string, operation: AccountOperation) {
  if (operation.action === "promote") await promoteToActive(orgId, operation.profileIds, operation.scope);
  if (operation.action === "dismiss")
    await dismissDuplicate(orgId, actorId, operation.profileIdA, operation.profileIdB);
  if (operation.action === "merge") await mergeCampProfiles(orgId, actorId, operation.primaryId, operation.duplicateId);
  if (operation.action === "delete") await deleteProfiles(orgId, operation.profileIds);
  return { success: true as const };
}
