import { AuthError, ForbiddenError } from "@/lib/errors/errors";
import { getPlayaos } from "@/lib/playaos";
import { getCurrentMember } from "@/lib/playaos/current-member";
import { getMemberToken } from "@/lib/playaos/token";

export type { AdminMemberTagsPageData, MemberTagSummary } from "@/lib/playaos/domains/tags";

export async function getAdminMemberTagsPageData() {
  const member = await getCurrentMember();
  if (!member) throw new AuthError();
  if (member.role !== "admin" && member.role !== "super_admin") {
    throw new ForbiddenError("Admin access required");
  }

  const memberToken = await getMemberToken();
  if (!memberToken) throw new AuthError();
  return getPlayaos(memberToken).tags.getAdminPageData();
}
