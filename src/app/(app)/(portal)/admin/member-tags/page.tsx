import { and, count, eq } from "drizzle-orm";

import { SectionCard } from "@/components/ui/section-card";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { isUniqueViolation } from "@/lib/drizzle/errors";
import { memberTagAssignments, memberTags, profiles } from "@/lib/drizzle/schema/schema";

import { MemberTagsManager } from "./member-tags-manager";

const TAG_COLORS = ["neutral", "primary", "secondary", "accent", "info", "success", "warning", "error"] as const;
type TagColor = (typeof TAG_COLORS)[number];

async function createTag(formData: FormData): Promise<{ error?: string }> {
  "use server";
  const { orgId } = await requireOrgContext();

  const name = formData.get("name") as string;
  const description = (formData.get("description") as string) || null;
  const color = (formData.get("color") as TagColor) || "neutral";

  try {
    await db.insert(memberTags).values({ name, description, color, orgId });
  } catch (error: unknown) {
    if (isUniqueViolation(error)) return { error: "A tag with this name already exists" };
    return { error: error instanceof Error ? error.message : "Unknown error" };
  }

  invalidate.adminMemberTags();
  return {};
}

async function updateTag(tagId: string, formData: FormData): Promise<{ error?: string }> {
  "use server";
  const { orgId } = await requireOrgContext();

  const name = formData.get("name") as string;
  const description = (formData.get("description") as string) || null;
  const color = (formData.get("color") as TagColor) || "neutral";

  try {
    await db
      .update(memberTags)
      .set({ name, description, color })
      .where(and(eq(memberTags.id, tagId), eq(memberTags.orgId, orgId)));
  } catch (error: unknown) {
    return { error: (error as Error).message };
  }

  invalidate.adminMemberTags();
  return {};
}

async function deleteTag(tagId: string): Promise<{ error?: string }> {
  "use server";

  try {
    await db.delete(memberTags).where(eq(memberTags.id, tagId));
  } catch (error: unknown) {
    return { error: (error as Error).message };
  }

  invalidate.adminMemberTags();
  return {};
}

async function assignTag(userId: string, tagId: string): Promise<{ error?: string }> {
  "use server";
  const { orgId, profileId } = await requireOrgContext();

  try {
    await db.insert(memberTagAssignments).values({
      userId,
      tagId,
      assignedBy: profileId,
      orgId,
    });
  } catch (error: unknown) {
    if (isUniqueViolation(error)) return { error: "Member already has this tag" };
    return { error: error instanceof Error ? error.message : "Unknown error" };
  }

  invalidate.adminMemberTags();
  return {};
}

async function removeTag(userId: string, tagId: string): Promise<{ error?: string }> {
  "use server";
  const { orgId } = await requireOrgContext();

  try {
    await db
      .delete(memberTagAssignments)
      .where(
        and(
          eq(memberTagAssignments.userId, userId),
          eq(memberTagAssignments.tagId, tagId),
          eq(memberTagAssignments.orgId, orgId),
        ),
      );
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : "Unknown error" };
  }

  invalidate.adminMemberTags();
  return {};
}

export default async function AdminMemberTagsPage() {
  const { orgId } = await requireOrgContext();

  // Get all tags with assignment counts via select + subquery
  const allTagsWithCounts = await db
    .select({
      id: memberTags.id,
      name: memberTags.name,
      description: memberTags.description,
      color: memberTags.color,
      memberCount: count(memberTagAssignments.id),
    })
    .from(memberTags)
    .leftJoin(memberTagAssignments, eq(memberTags.id, memberTagAssignments.tagId))
    .where(eq(memberTags.orgId, orgId))
    .groupBy(memberTags.id, memberTags.name, memberTags.description, memberTags.color)
    .orderBy(memberTags.name);

  // Get members with their tags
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

  // Get tag assignments with tag info
  const assignments = await db
    .select({
      id: memberTagAssignments.id,
      userId: memberTagAssignments.userId,
      tagId: memberTagAssignments.tagId,
      tagName: memberTags.name,
      tagColor: memberTags.color,
    })
    .from(memberTagAssignments)
    .leftJoin(memberTags, eq(memberTagAssignments.tagId, memberTags.id))
    .where(eq(memberTagAssignments.orgId, orgId));

  // Group assignments by userId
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
    color: t.color as TagColor,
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
        color: (a.tag?.color ?? "neutral") as TagColor,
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
