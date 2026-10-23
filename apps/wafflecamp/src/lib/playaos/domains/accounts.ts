import type { AdminAccountsOperation, AdminAccountsPage, PlayaOSClient } from "@playaos/api-client";

import type {
  AccountProfile,
  DuplicateGroup,
  NeedsAttentionProfile,
  NeedsAttentionReason,
  OrphanProfile,
} from "@/app/(portal)/admin/accounts/actions";

const REASONS: Record<AdminAccountsPage["needsAttention"][number]["category"], NeedsAttentionReason> = {
  "registered-admin": "admin_registered",
  "registered-member": "member_registered",
  "new-user-signed-in": "default_name_signed_in",
};
const LABELS: Record<NeedsAttentionReason, string> = {
  admin_registered: "Admin with registered status — cannot access dashboard",
  member_registered: "Member with registered status — needs promotion",
  default_name_signed_in: "Signed in but name never updated from default",
};
function accountFromApi(profile: AdminAccountsPage["duplicates"][number]["profiles"][number]): AccountProfile {
  return {
    id: profile.id,
    firstName: profile.firstName,
    lastName: profile.lastName,
    email: profile.email ?? "",
    role: profile.role ?? "",
    status: profile.status ?? "",
    provider: profile.provider,
    lastSignIn: profile.lastSignIn,
    createdAt: profile.createdAt ?? "",
    applicationCount: profile.applicationCount,
    campYearCount: profile.campYearCount,
  };
}
export function buildAccountsDomain(getClient: () => PlayaOSClient) {
  return {
    async page() {
      const page = await getClient().admin.accounts.page();
      const duplicates: DuplicateGroup[] = [];
      for (const group of page.duplicates) {
        if (group.distance !== 0) continue;
        for (let i = 0; i < group.profiles.length; i++) {
          for (let j = i + 1; j < group.profiles.length; j++) {
            duplicates.push({
              confidence: "high",
              profiles: [accountFromApi(group.profiles[i]), accountFromApi(group.profiles[j])],
            });
          }
        }
      }
      const needsAttention: NeedsAttentionProfile[] = page.needsAttention.map((profile) => {
        const reason = REASONS[profile.category];
        return {
          id: profile.id,
          firstName: profile.firstName,
          lastName: profile.lastName,
          email: profile.email ?? "",
          role: profile.role ?? "",
          status: profile.status ?? "",
          provider: profile.provider,
          lastSignIn: profile.lastSignIn,
          createdAt: profile.createdAt ?? "",
          reason,
          reasonLabel: LABELS[reason],
        };
      });
      const orphans: OrphanProfile[] = page.orphans.map((profile) => ({
        id: profile.id,
        email: profile.email ?? "",
        provider: profile.provider,
        createdAt: profile.createdAt ?? "",
      }));
      return { duplicates, needsAttention, orphans };
    },
    async operate(operation: AdminAccountsOperation) {
      await getClient().admin.accounts.operate(operation);
    },
  };
}
export type AccountsDomain = ReturnType<typeof buildAccountsDomain>;
