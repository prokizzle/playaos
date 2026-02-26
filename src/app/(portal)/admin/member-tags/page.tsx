import { invalidate } from "@/lib/cache";
import { createServiceClient } from "@/lib/supabase/server";

import { MemberTagsManager } from "./member-tags-manager";

const TAG_COLORS = ["neutral", "primary", "secondary", "accent", "info", "success", "warning", "error"] as const;
type TagColor = (typeof TAG_COLORS)[number];

async function createTag(formData: FormData): Promise<{ error?: string }> {
  "use server";
  const supabase = await createServiceClient();

  const name = formData.get("name") as string;
  const description = (formData.get("description") as string) || null;
  const color = (formData.get("color") as TagColor) || "neutral";

  const { error } = await supabase.from("member_tags").insert({ name, description, color });

  if (error) {
    if (error.code === "23505") return { error: "A tag with this name already exists" };
    return { error: error.message };
  }

  invalidate.adminMemberTags();
  return {};
}

async function updateTag(tagId: string, formData: FormData): Promise<{ error?: string }> {
  "use server";
  const supabase = await createServiceClient();

  const name = formData.get("name") as string;
  const description = (formData.get("description") as string) || null;
  const color = (formData.get("color") as TagColor) || "neutral";

  const { error } = await supabase.from("member_tags").update({ name, description, color }).eq("id", tagId);

  if (error) return { error: error.message };

  invalidate.adminMemberTags();
  return {};
}

async function deleteTag(tagId: string): Promise<{ error?: string }> {
  "use server";
  const supabase = await createServiceClient();

  const { error } = await supabase.from("member_tags").delete().eq("id", tagId);

  if (error) return { error: error.message };

  invalidate.adminMemberTags();
  return {};
}

async function assignTag(userId: string, tagId: string): Promise<{ error?: string }> {
  "use server";
  const supabase = await createServiceClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase.from("member_tag_assignments").insert({
    user_id: userId,
    tag_id: tagId,
    assigned_by: user?.id,
  });

  if (error) {
    if (error.code === "23505") return { error: "Member already has this tag" };
    return { error: error.message };
  }

  invalidate.adminMemberTags();
  return {};
}

async function removeTag(userId: string, tagId: string): Promise<{ error?: string }> {
  "use server";
  const supabase = await createServiceClient();

  const { error } = await supabase.from("member_tag_assignments").delete().eq("user_id", userId).eq("tag_id", tagId);

  if (error) return { error: error.message };

  invalidate.adminMemberTags();
  return {};
}

export default async function AdminMemberTagsPage() {
  const supabase = await createServiceClient();

  // Get all tags with assignment counts
  const { data: tags } = await supabase
    .from("member_tags")
    .select(`
      id,
      name,
      description,
      color,
      member_tag_assignments(count)
    `)
    .order("name");

  // Get members with their tags (use typed client for profiles)
  const typedSupabase = await createServiceClient();
  const { data: members } = await typedSupabase
    .from("profiles")
    .select("id, name, email, status")
    .in("status", ["active", "approved", "pending"])
    .order("name");

  // Get tag assignments separately
  const { data: assignments } = await supabase.from("member_tag_assignments").select(`
      user_id,
      tag_id,
      tag:member_tags(id, name, color)
    `);

  // Group assignments by user_id
  const assignmentsByUser = new Map<
    string,
    Array<{ tag_id: string; tag: { id: string; name: string; color: string | null } }>
  >();
  (assignments ?? []).forEach(
    (a: { user_id: string; tag_id: string; tag: { id: string; name: string; color: string | null } }) => {
      if (!assignmentsByUser.has(a.user_id)) {
        assignmentsByUser.set(a.user_id, []);
      }
      assignmentsByUser.get(a.user_id)?.push(a);
    },
  );

  const transformedTags =
    (
      tags as Array<{
        id: string;
        name: string;
        description: string | null;
        color: string;
        member_tag_assignments: Array<{ count: number }>;
      }> | null
    )?.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      color: t.color as TagColor,
      memberCount: t.member_tag_assignments?.[0]?.count ?? 0,
    })) || [];

  const transformedMembers =
    members?.map((m) => ({
      id: m.id,
      name: m.name ?? "Unknown",
      email: m.email,
      status: m.status,
      tags:
        assignmentsByUser.get(m.id)?.map((a) => ({
          id: a.tag?.id ?? a.tag_id,
          name: a.tag?.name ?? "Unknown",
          color: (a.tag?.color ?? "neutral") as TagColor,
        })) || [],
    })) || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Member Tags</h1>
        <p className="text-base-content/60">Create and assign labels to members</p>
      </div>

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
    </div>
  );
}
