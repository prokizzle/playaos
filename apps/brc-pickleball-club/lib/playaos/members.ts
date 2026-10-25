import "server-only";

import type { DuesStatus, Member, MemberRole } from "@playaos/api-client";
import { readAdminCampYear, type BrcAdminContext } from "./admin-context";
import { listAll } from "./pagination";

export type EnrichedMember = Member & { dues: DuesStatus | null };

/** One batch per endpoint; financial read failures never become empty balances. */
export async function listMembers(
  ctx: BrcAdminContext,
  opts?: { role?: MemberRole; status?: string; year?: number },
): Promise<EnrichedMember[]> {
  const year = opts?.year ?? (await readAdminCampYear(ctx));
  const [members, dues] = await Promise.all([
    listAll((cursor) => ctx.client.members.list({ role: opts?.role, status: opts?.status, cursor })),
    listAll((cursor) => ctx.client.dues.list({ year, cursor })),
  ]);
  if (members.some((member) => member.orgId !== ctx.claims.orgId)) {
    throw new Error("Member response belongs to another camp.");
  }
  if (dues.some((row) => row.year !== year)) {
    throw new Error("Dues response does not match the configured camp year.");
  }
  const duesByUserId = new Map(dues.map((row) => [row.userId, row]));
  return members.map((member) => ({ ...member, dues: duesByUserId.get(member.id) ?? null }));
}
