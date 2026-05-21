"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod/v4";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { isUniqueViolation } from "@/lib/drizzle/errors";
import { memberTagAssignments, memberTags } from "@/lib/drizzle/schema/schema";
import { ConflictError, ValidationError } from "@/lib/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";

import { tagColorSchema } from "./tag-colors";

// Trim + UUID-validate at the boundary so malformed IDs surface as a clean
// VALIDATION result instead of falling through to the DB and emitting a
// generic UNKNOWN error from a postgres uuid-cast failure.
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
        await db.insert(memberTags).values({ ...input, orgId });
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
        await db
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

      await db.delete(memberTags).where(and(eq(memberTags.id, id), eq(memberTags.orgId, orgId)));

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

      try {
        await db.insert(memberTagAssignments).values({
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

      await db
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
