import { db } from "@playa-os/db/client";
import { memberTagAssignments, memberTags, profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, count, eq } from "drizzle-orm";

import { assignTag, createTag, deleteTag, removeTag, updateTag } from "./actions";
import { MemberTagsManager } from "./member-tags-manager";
import { TAG_COLORS, type TagColor } from "./tag-colors";

/** Coerce a raw DB color string into a known TagColor. `memberTags.color`
 *  is nullable + free-form text in the schema; legacy rows or manual writes
 *  could carry values that aren't in the DaisyUI palette and would emit
 *  invalid `badge-<color>` class names. */
function asTagColor(raw: string | null | undefined): TagColor {
  if (raw && (TAG_COLORS as readonly string[]).includes(raw)) return raw as TagColor;
  return "neutral";
}

export default async function AdminMemberTagsPage() {
  const { orgId } = await requireAdminContext();

  const allTagsWithCounts = await db
    .select({
      id: memberTags.id,
      name: memberTags.name,
      description: memberTags.description,
      color: memberTags.color,
      memberCount: count(memberTagAssignments.id),
    })
    .from(memberTags)
    // V1: scope assignments by orgId on the join so a cross-org assignment
    // row (in the unlikely case of a tagId collision) can't inflate counts.
    .leftJoin(
      memberTagAssignments,
      and(eq(memberTags.id, memberTagAssignments.tagId), eq(memberTagAssignments.orgId, orgId)),
    )
    .where(eq(memberTags.orgId, orgId))
    .groupBy(memberTags.id, memberTags.name, memberTags.description, memberTags.color)
    .orderBy(memberTags.name);

  const members = await db
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      status: profiles.status,
    })
    .from(profiles)
    .where(eq(profiles.orgId, orgId))
    .orderBy(profiles.name);

  const assignments = await db
    .select({
      id: memberTagAssignments.id,
      userId: memberTagAssignments.userId,
      tagId: memberTagAssignments.tagId,
      tagName: memberTags.name,
      tagColor: memberTags.color,
    })
    .from(memberTagAssignments)
    // V1: scope the tag join by orgId so we can't pull a tag row that
    // belongs to a different org if tag IDs ever overlap.
    .leftJoin(memberTags, and(eq(memberTagAssignments.tagId, memberTags.id), eq(memberTags.orgId, orgId)))
    .where(eq(memberTagAssignments.orgId, orgId));

  const assignmentsByUser = new Map<
    string,
    Array<{ tagId: string; tag: { id: string; name: string; color: string | null } }>
  >();
  assignments.forEach((a) => {
    if (!assignmentsByUser.has(a.userId)) {
      assignmentsByUser.set(a.userId, []);
    }
    assignmentsByUser.get(a.userId)?.push({
      tagId: a.tagId,
      tag: { id: a.tagId, name: a.tagName ?? "Unknown", color: a.tagColor ?? null },
    });
  });

  const transformedTags = allTagsWithCounts.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    color: asTagColor(t.color),
    memberCount: t.memberCount ?? 0,
  }));

  const transformedMembers = members.map((m) => ({
    id: m.id,
    name: m.name ?? "Unknown",
    email: m.email,
    status: m.status,
    tags:
      assignmentsByUser.get(m.id)?.map((a) => ({
        id: a.tag?.id ?? a.tagId,
        name: a.tag?.name ?? "Unknown",
        color: asTagColor(a.tag?.color),
      })) || [],
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Member Tags</h1>
        <p className="text-base-content/60">Create and assign labels to members</p>
      </div>

      <SectionCard>
        <MemberTagsManager
          tags={transformedTags}
          members={transformedMembers}
          tagColors={TAG_COLORS}
          actions={{
            createTag,
            updateTag,
            deleteTag,
            assignTag,
            removeTag,
          }}
        />
      </SectionCard>
    </div>
  );
}
