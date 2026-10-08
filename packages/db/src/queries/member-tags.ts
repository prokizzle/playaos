import { and, eq, inArray, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { memberTagAssignments, memberTags, profiles } from "../schema/schema";

type TagInput = {
  name: string;
  description?: string | null;
  color?: string | null;
};

/** List all member tags for an org, ordered by name. */
export async function listMemberTags(orgId: string) {
  return dbAdmin.query.memberTags.findMany({
    where: eq(memberTags.orgId, orgId),
    orderBy: memberTags.name,
  });
}

/** List member tags with assignment counts, scoped to one org. */
export async function listMemberTagsWithMemberCount(orgId: string) {
  return dbAdmin
    .select({
      id: memberTags.id,
      name: memberTags.name,
      description: memberTags.description,
      color: memberTags.color,
      createdAt: memberTags.createdAt,
      orgId: memberTags.orgId,
      memberCount: sql<number>`count(distinct ${profiles.id})::int`,
    })
    .from(memberTags)
    .leftJoin(
      memberTagAssignments,
      and(eq(memberTagAssignments.tagId, memberTags.id), eq(memberTagAssignments.orgId, orgId)),
    )
    .leftJoin(profiles, and(eq(memberTagAssignments.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(eq(memberTags.orgId, orgId))
    .groupBy(
      memberTags.id,
      memberTags.name,
      memberTags.description,
      memberTags.color,
      memberTags.createdAt,
      memberTags.orgId,
    )
    .orderBy(memberTags.name);
}

/** Get a single tag by ID, scoped to the org. */
export async function getMemberTagById(id: string, orgId: string) {
  return dbAdmin.query.memberTags.findFirst({
    where: and(eq(memberTags.id, id), eq(memberTags.orgId, orgId)),
  });
}

/** Create a member tag in an org. Returns the inserted row. */
export async function createMemberTag(orgId: string, input: TagInput) {
  const [row] = await dbAdmin
    .insert(memberTags)
    .values({ name: input.name, description: input.description, color: input.color ?? "neutral", orgId })
    .returning();
  return row;
}

/**
 * Update a member tag, scoped to the org. Returns the updated row, or
 * `undefined` if no tag with that ID exists in the org. Only fields that are
 * not `undefined` are written, so omitting `description`/`color` leaves them
 * unchanged rather than clearing them.
 */
export async function updateMemberTag(id: string, orgId: string, input: Partial<TagInput>) {
  const set: Partial<typeof memberTags.$inferInsert> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.description !== undefined) set.description = input.description;
  if (input.color !== undefined) set.color = input.color ?? "neutral";

  // No defined fields → `.set({})` would generate invalid SQL. Return the
  // existing row unchanged, matching how updateShelterById/updateDocument
  // handle the empty-update case.
  if (Object.keys(set).length === 0) return getMemberTagById(id, orgId);

  const [row] = await dbAdmin
    .update(memberTags)
    .set(set)
    .where(and(eq(memberTags.id, id), eq(memberTags.orgId, orgId)))
    .returning();
  return row;
}

/**
 * Delete a member tag, scoped to the org. Returns the deleted row, or
 * `undefined` if no tag with that ID exists in the org.
 */
export async function deleteMemberTag(id: string, orgId: string) {
  const [row] = await dbAdmin
    .delete(memberTags)
    .where(and(eq(memberTags.id, id), eq(memberTags.orgId, orgId)))
    .returning();
  return row;
}

/** Get the tags assigned to a member, scoped to the org. */
export async function getMemberTags(memberId: string, orgId: string) {
  const rows = await dbAdmin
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

/** List all assigned member-tag pairs for one org, with tag display fields. */
export async function listMemberTagAssignments(orgId: string) {
  return dbAdmin
    .select({
      memberId: memberTagAssignments.userId,
      tagId: memberTagAssignments.tagId,
      tag: {
        id: memberTags.id,
        name: memberTags.name,
        color: memberTags.color,
      },
    })
    .from(memberTagAssignments)
    .innerJoin(memberTags, and(eq(memberTagAssignments.tagId, memberTags.id), eq(memberTags.orgId, orgId)))
    .innerJoin(profiles, and(eq(memberTagAssignments.userId, profiles.id), eq(profiles.orgId, orgId)))
    .where(eq(memberTagAssignments.orgId, orgId))
    .orderBy(memberTagAssignments.userId, memberTags.name);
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

/** Thrown by {@link setMemberTags} when the member is not a profile in this org. */
export class InvalidMemberError extends Error {
  code = "MEMBER_NOT_FOUND" as const;
  constructor(message = "Member does not belong to this org") {
    super(message);
    this.name = "InvalidMemberError";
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

  return dbAdmin.transaction(async (tx) => {
    // Validate the member profile belongs to this org before writing assignment
    // rows that FK-reference it — `member_tag_assignments.user_id` only
    // references `profiles.id`, so a cross-org memberId would otherwise pair
    // another tenant's profile with the caller's orgId (PLA-764).
    const member = await tx.query.profiles.findFirst({
      where: and(eq(profiles.id, memberId), eq(profiles.orgId, orgId)),
      columns: { id: true },
    });
    if (!member) {
      throw new InvalidMemberError();
    }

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

/** Add/remove one assignment without replacing unrelated tags or racing a read/modify/write. */
export async function changeMemberTagAssignment(input: {
  memberId: string;
  tagId: string;
  orgId: string;
  assignedBy: string;
  remove?: boolean;
}) {
  const { memberId, tagId, orgId, assignedBy, remove } = input;
  return dbAdmin.transaction(async (tx) => {
    const [member] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.id, memberId), eq(profiles.orgId, orgId)))
      .for("share");
    if (!member) throw new InvalidMemberError();
    const [tag] = await tx
      .select({ id: memberTags.id })
      .from(memberTags)
      .where(and(eq(memberTags.id, tagId), eq(memberTags.orgId, orgId)))
      .for("share");
    if (!tag) throw new InvalidMemberTagError();
    if (remove) {
      await tx
        .delete(memberTagAssignments)
        .where(
          and(
            eq(memberTagAssignments.orgId, orgId),
            eq(memberTagAssignments.userId, memberId),
            eq(memberTagAssignments.tagId, tagId),
          ),
        );
    } else {
      await tx.insert(memberTagAssignments).values({ userId: memberId, tagId, orgId, assignedBy });
    }
    return { memberId, tagId };
  });
}
