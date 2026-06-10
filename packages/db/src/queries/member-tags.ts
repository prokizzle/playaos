import { and, eq, inArray } from "drizzle-orm";

import { db } from "../client";
import { memberTagAssignments, memberTags } from "../schema/schema";

type TagInput = {
  name: string;
  description?: string | null;
  color?: string | null;
};

/** List all member tags for an org, ordered by name. */
export async function listMemberTags(orgId: string) {
  return db.query.memberTags.findMany({
    where: eq(memberTags.orgId, orgId),
    orderBy: memberTags.name,
  });
}

/** Get a single tag by ID, scoped to the org. */
export async function getMemberTagById(id: string, orgId: string) {
  return db.query.memberTags.findFirst({
    where: and(eq(memberTags.id, id), eq(memberTags.orgId, orgId)),
  });
}

/** Create a member tag in an org. Returns the inserted row. */
export async function createMemberTag(orgId: string, input: TagInput) {
  const [row] = await db
    .insert(memberTags)
    .values({ name: input.name, description: input.description, color: input.color ?? "neutral", orgId })
    .returning();
  return row;
}

/**
 * Update a member tag, scoped to the org. Returns the updated row, or
 * `undefined` if no tag with that ID exists in the org.
 */
export async function updateMemberTag(id: string, orgId: string, input: TagInput) {
  const [row] = await db
    .update(memberTags)
    .set({ name: input.name, description: input.description, color: input.color ?? "neutral" })
    .where(and(eq(memberTags.id, id), eq(memberTags.orgId, orgId)))
    .returning();
  return row;
}

/**
 * Delete a member tag, scoped to the org. Returns the deleted row, or
 * `undefined` if no tag with that ID exists in the org.
 */
export async function deleteMemberTag(id: string, orgId: string) {
  const [row] = await db
    .delete(memberTags)
    .where(and(eq(memberTags.id, id), eq(memberTags.orgId, orgId)))
    .returning();
  return row;
}

/** Get the tags assigned to a member, scoped to the org. */
export async function getMemberTags(memberId: string, orgId: string) {
  const rows = await db
    .select({
      id: memberTags.id,
      name: memberTags.name,
      description: memberTags.description,
      color: memberTags.color,
      createdAt: memberTags.createdAt,
      orgId: memberTags.orgId,
    })
    .from(memberTagAssignments)
    .innerJoin(memberTags, and(eq(memberTagAssignments.tagId, memberTags.id), eq(memberTags.orgId, orgId)))
    .where(and(eq(memberTagAssignments.userId, memberId), eq(memberTagAssignments.orgId, orgId)))
    .orderBy(memberTags.name);
  return rows;
}

/**
 * Replace a member's full tag set atomically. Inside a single transaction:
 * delete all existing assignments for (memberId, orgId), then insert one row
 * per tag in `tagIds`. Every tagId is validated to belong to the same org
 * (the FK on `memberTagAssignments.tagId` only references `memberTags.id`,
 * not a composite (id, orgId) key, so a cross-org tagId would otherwise
 * create a row that surfaces another tenant's tag).
 *
 * Throws `{ code: "INVALID_TAG" }` if any tagId is not an org-owned tag.
 */
export class InvalidMemberTagError extends Error {
  code = "INVALID_TAG" as const;
  constructor(message = "One or more tags do not belong to this org") {
    super(message);
    this.name = "InvalidMemberTagError";
  }
}

export async function setMemberTags(input: {
  memberId: string;
  orgId: string;
  tagIds: string[];
  assignedBy?: string | null;
}) {
  const { memberId, orgId, tagIds, assignedBy } = input;
  // Dedupe so repeated tagIds don't violate the (user_id, tag_id) unique key.
  const uniqueTagIds = Array.from(new Set(tagIds));

  return db.transaction(async (tx) => {
    if (uniqueTagIds.length > 0) {
      const owned = await tx
        .select({ id: memberTags.id })
        .from(memberTags)
        .where(and(inArray(memberTags.id, uniqueTagIds), eq(memberTags.orgId, orgId)));
      if (owned.length !== uniqueTagIds.length) {
        throw new InvalidMemberTagError();
      }
    }

    await tx
      .delete(memberTagAssignments)
      .where(and(eq(memberTagAssignments.userId, memberId), eq(memberTagAssignments.orgId, orgId)));

    if (uniqueTagIds.length > 0) {
      await tx.insert(memberTagAssignments).values(
        uniqueTagIds.map((tagId) => ({
          userId: memberId,
          tagId,
          assignedBy: assignedBy ?? null,
          orgId,
        })),
      );
    }
  });
}
