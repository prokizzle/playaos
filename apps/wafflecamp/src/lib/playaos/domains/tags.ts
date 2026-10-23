import {
  ApiClientError,
  type MemberTagAssignment,
  type MemberTagWithMemberCount,
  type PlayaOSClient,
} from "@playaos/api-client";

import { logError } from "@/lib/errors/logger";
import { normalizeTagColor, type TagColor } from "@/lib/member-tags/tag-colors";
import { createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

export interface MemberTagSummary {
  id: string;
  name: string;
  description: string | null;
  color: TagColor;
  memberCount: number;
}

export interface MemberTagAssignmentSummary {
  id: string;
  name: string;
  color: TagColor;
}

interface MemberWithTags {
  id: string;
  name: string;
  email: string;
  status: string | null;
  tags: MemberTagAssignmentSummary[];
}

export interface AdminMemberTagsPageData {
  tags: MemberTagSummary[];
  members: MemberWithTags[];
}

export interface TagInput {
  name: string;
  description: string | null;
  color: TagColor;
}

type TagMutationResult = { error?: string };

export interface TagsDomain {
  create(input: TagInput): Promise<TagMutationResult>;
  update(id: string, input: TagInput): Promise<TagMutationResult>;
  delete(id: string): Promise<TagMutationResult>;
  assign(memberId: string, tagId: string, assignedBy: string): Promise<TagMutationResult>;
  remove(memberId: string, tagId: string): Promise<TagMutationResult>;
  getAdminPageData(): Promise<AdminMemberTagsPageData>;
}

const PAGE_LIMIT = 100;
const MAX_PAGES = 20;
function fromApiTags(
  tagRows: MemberTagWithMemberCount[],
  assignments: MemberTagAssignment[],
  members: Array<{ id: string; name: string | null; email: string; status: string | null }>,
): AdminMemberTagsPageData {
  const assignmentsByMember = new Map<string, MemberTagAssignment[]>();
  for (const assignment of assignments) {
    const memberAssignments = assignmentsByMember.get(assignment.memberId) ?? [];
    memberAssignments.push(assignment);
    assignmentsByMember.set(assignment.memberId, memberAssignments);
  }

  return {
    tags: tagRows.map((tag) => ({
      id: tag.id,
      name: tag.name,
      description: tag.description,
      color: normalizeTagColor(tag.color),
      memberCount: tag.memberCount,
    })),
    members: members.map((member) => ({
      id: member.id,
      name: member.name ?? "Unknown",
      email: member.email,
      status: member.status,
      tags: (assignmentsByMember.get(member.id) ?? []).map((assignment) => ({
        id: assignment.tag.id || assignment.tagId,
        name: assignment.tag.name || "Unknown",
        color: normalizeTagColor(assignment.tag.color),
      })),
    })),
  };
}

async function apiTagMutation(
  operation: () => Promise<unknown>,
  duplicateMessage?: string,
): Promise<TagMutationResult> {
  try {
    await operation();
    return {};
  } catch (error) {
    if (error instanceof ApiClientError) {
      return { error: error.status === 409 && duplicateMessage ? duplicateMessage : error.message };
    }
    throw error;
  }
}

function playaosTags(getClient: () => PlayaOSClient): TagsDomain {
  return {
    create: (input) => apiTagMutation(() => getClient().tags.create(input), "A tag with this name already exists"),
    update: (id, input) => apiTagMutation(() => getClient().tags.update(id, input)),
    delete: (id) => apiTagMutation(() => getClient().tags.delete(id)),
    assign: (memberId, tagId) =>
      apiTagMutation(() => getClient().tags.assign(memberId, tagId), "Member already has this tag"),
    remove: (memberId, tagId) => apiTagMutation(() => getClient().tags.remove(memberId, tagId)),
    async getAdminPageData() {
      const client = getClient();
      const [tagRows, assignments, members] = await Promise.all([
        client.tags.list(),
        client.tags.assignments(),
        (async () => {
          const rows: Array<{ id: string; name: string | null; email: string; status: string | null }> = [];
          let cursor: string | undefined;
          for (let page = 0; page < MAX_PAGES; page++) {
            const result = await client.members.list({ statuses: "active,pending", limit: PAGE_LIMIT, cursor });
            rows.push(...result.data.map(({ id, name, email, status }) => ({ id, name, email, status })));
            if (!result.nextCursor) break;
            cursor = result.nextCursor;
          }
          return rows;
        })(),
      ]);
      tagRows.sort((a, b) => a.name.localeCompare(b.name));
      members.sort((a, b) => (a.name ?? "Unknown").localeCompare(b.name ?? "Unknown"));
      return fromApiTags(tagRows, assignments, members);
    },
  };
}

interface LegacyTagRow {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  member_tag_assignments: Array<{ count: number }> | null;
}

interface LegacyAssignmentRow {
  user_id: string;
  tag_id: string;
  tag: { id: string; name: string; color: string | null } | null;
}

function legacyTags(): TagsDomain {
  return {
    async create(input) {
      const { error } = await createServiceClient().from("member_tags").insert(input);
      return error ? { error: error.code === "23505" ? "A tag with this name already exists" : error.message } : {};
    },
    async update(id, input) {
      const { error } = await createServiceClient().from("member_tags").update(input).eq("id", id);
      return error ? { error: error.message } : {};
    },
    async delete(id) {
      const { error } = await createServiceClient().from("member_tags").delete().eq("id", id);
      return error ? { error: error.message } : {};
    },
    async assign(memberId, tagId, assignedBy) {
      const { error } = await createServiceClient()
        .from("member_tag_assignments")
        .insert({ user_id: memberId, tag_id: tagId, assigned_by: assignedBy });
      return error ? { error: error.code === "23505" ? "Member already has this tag" : error.message } : {};
    },
    async remove(memberId, tagId) {
      const { error } = await createServiceClient()
        .from("member_tag_assignments")
        .delete()
        .eq("user_id", memberId)
        .eq("tag_id", tagId);
      return error ? { error: error.message } : {};
    },
    async getAdminPageData() {
      const supabase = createServiceClient();
      const [tagsResult, membersResult, assignmentsResult] = await Promise.all([
        supabase
          .from("member_tags")
          .select("id, name, description, color, member_tag_assignments(count)")
          .order("name"),
        supabase.from("profiles").select("id, name, email, status").in("status", ["active", "pending"]).order("name"),
        supabase.from("member_tag_assignments").select("user_id, tag_id, tag:member_tags(id, name, color)"),
      ]);
      if (tagsResult.error) {
        logError(tagsResult.error, { action: "adminMemberTagsListTags" });
        throw new Error(`Failed to load member tags: ${tagsResult.error.message}`);
      }
      if (membersResult.error) {
        logError(membersResult.error, { action: "adminMemberTagsListProfiles" });
        throw new Error(`Failed to load members: ${membersResult.error.message}`);
      }
      if (assignmentsResult.error) {
        logError(assignmentsResult.error, { action: "adminMemberTagsListAssignments" });
        throw new Error(`Failed to load tag assignments: ${assignmentsResult.error.message}`);
      }

      const tagRows = (tagsResult.data ?? []) as LegacyTagRow[];
      const assignmentRows = (assignmentsResult.data ?? []) as LegacyAssignmentRow[];
      const members = membersResult.data ?? [];
      const assignments: MemberTagAssignment[] = assignmentRows.map((row) => ({
        memberId: row.user_id,
        tagId: row.tag_id,
        tag: {
          id: row.tag?.id ?? row.tag_id,
          name: row.tag?.name ?? "Unknown",
          color: row.tag?.color ?? null,
        },
      }));
      return fromApiTags(
        tagRows.map((tag) => ({
          id: tag.id,
          name: tag.name,
          description: tag.description,
          color: tag.color,
          orgId: "",
          createdAt: null,
          memberCount: tag.member_tag_assignments?.[0]?.count ?? 0,
        })),
        assignments,
        members,
      );
    },
  };
}

export function buildTagsDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("tags"),
): TagsDomain {
  return backend === "playaos" ? playaosTags(getClient) : legacyTags();
}
