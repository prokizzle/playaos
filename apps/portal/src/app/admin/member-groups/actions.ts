"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  createGroupWithLeader,
  renameGroup,
  transferGroupLeadership,
} from "@playa-os/portal-data/queries/member-groups-admin";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { z } from "zod/v4";

/**
 * Admin management of member groups (PLA-974).
 *
 * Authorization is `requireAdminContext()` here; every domain function is
 * additionally org-scoped, so a crafted group or profile id from another camp is
 * rejected in `portal-data` rather than relying on this layer alone.
 */

const uuidSchema = z.string().trim().uuid("Must be a valid ID");
const nameSchema = z.string().trim().min(1, "Group name is required").max(120, "Group name is too long");

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid input");
  return parsed.data;
}

export async function createMemberGroupAction(formData: FormData): Promise<Result<{ id: string }>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const name = parse(nameSchema, formData.get("name") ?? "");
      const leaderProfileId = parse(uuidSchema, formData.get("leader_profile_id") ?? "");

      const group = await createGroupWithLeader({ orgId, name, leaderProfileId });
      invalidate.memberGroup();
      return group;
    },
    { action: "createMemberGroupAction" },
  );
}

export async function renameMemberGroupAction(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const groupId = parse(uuidSchema, formData.get("group_id") ?? "");
      const name = parse(nameSchema, formData.get("name") ?? "");

      await renameGroup(groupId, orgId, name);
      invalidate.memberGroup();
    },
    { action: "renameMemberGroupAction" },
  );
}

export async function transferMemberGroupLeadershipAction(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const groupId = parse(uuidSchema, formData.get("group_id") ?? "");
      const newLeaderProfileId = parse(uuidSchema, formData.get("new_leader_profile_id") ?? "");

      await transferGroupLeadership(groupId, orgId, newLeaderProfileId);
      invalidate.memberGroup();
    },
    { action: "transferMemberGroupLeadershipAction" },
  );
}
