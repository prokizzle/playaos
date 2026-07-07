"use server";

import { dbAdmin } from "@playa-os/db/client";
import { memberTagAssignments, memberTags, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, eq } from "drizzle-orm";
import { z } from "zod/v4";

import { tagColorSchema } from "./tag-colors";

const tagIdSchema = z.string().trim().uuid("Tag ID must be a UUID");
const memberIdSchema = z.string().trim().uuid("Member ID must be a UUID");

const tagFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  description: z
    .string()
    .trim()
    .transform((value) => (value.length > 0 ? value : null)),
  color: tagColorSchema.default("neutral"),
});

function parseTagFormData(formData: FormData) {
  const parsed = tagFormSchema.safeParse({
    name: formData.get("name") ?? "",
    description: formData.get("description") ?? "",
    color: formData.get("color") || "neutral",
  });

  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid tag");
  }

  return parsed.data;
}

function parseRequiredId(value: string, schema: z.ZodString) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid ID");
  }
  return parsed.data;
}

export async function createTag(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const input = parseTagFormData(formData);

      try {
        await dbAdmin.insert(memberTags).values({ ...input, orgId });
      } catch (error: unknown) {
        if (isUniqueViolation(error)) throw new ConflictError("A tag with this name already exists");
        throw error;
      }

      invalidate.adminMemberTags();
    },
    { action: "createTag" },
  );
}

export async function updateTag(tagId: string, formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const id = parseRequiredId(tagId, tagIdSchema);
      const input = parseTagFormData(formData);

      try {
        await dbAdmin
          .update(memberTags)
          .set(input)
          .where(and(eq(memberTags.id, id), eq(memberTags.orgId, orgId)));
      } catch (error: unknown) {
        if (isUniqueViolation(error)) throw new ConflictError("A tag with this name already exists");
        throw error;
      }

      invalidate.adminMemberTags();
    },
    { action: "updateTag" },
  );
}

export async function deleteTag(tagId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const id = parseRequiredId(tagId, tagIdSchema);

      await dbAdmin.delete(memberTags).where(and(eq(memberTags.id, id), eq(memberTags.orgId, orgId)));

      invalidate.adminMemberTags();
    },
    { action: "deleteTag" },
  );
}

export async function assignTag(userId: string, tagId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();
      const parsedUserId = parseRequiredId(userId, memberIdSchema);
      const parsedTagId = parseRequiredId(tagId, tagIdSchema);

      // Verify both sides of the FK belong to the caller's org BEFORE the
      // insert. The FK on memberTagAssignments.tagId only references
      // memberTags.id (not a composite (id, orgId) key), so a crafted
      // caller could otherwise create a cross-org row that joins would
      // surface as "Unknown" tag rows on the other tenant's UI.
      const [tag] = await dbAdmin
        .select({ id: memberTags.id })
        .from(memberTags)
        .where(and(eq(memberTags.id, parsedTagId), eq(memberTags.orgId, orgId)))
        .limit(1);
      if (!tag) throw new NotFoundError("Tag");

      const [member] = await dbAdmin
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.id, parsedUserId), eq(profiles.orgId, orgId)))
        .limit(1);
      if (!member) throw new NotFoundError("Member");

      try {
        await dbAdmin.insert(memberTagAssignments).values({
          userId: parsedUserId,
          tagId: parsedTagId,
          assignedBy: profileId,
          orgId,
        });
      } catch (error: unknown) {
        if (isUniqueViolation(error)) throw new ConflictError("Member already has this tag");
        throw error;
      }

      invalidate.adminMemberTags();
    },
    { action: "assignTag" },
  );
}

export async function removeTag(userId: string, tagId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const parsedUserId = parseRequiredId(userId, memberIdSchema);
      const parsedTagId = parseRequiredId(tagId, tagIdSchema);

      await dbAdmin
        .delete(memberTagAssignments)
        .where(
          and(
            eq(memberTagAssignments.userId, parsedUserId),
            eq(memberTagAssignments.tagId, parsedTagId),
            eq(memberTagAssignments.orgId, orgId),
          ),
        );

      invalidate.adminMemberTags();
    },
    { action: "removeTag" },
  );
}
