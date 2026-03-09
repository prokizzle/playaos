"use server";

import { and, eq, inArray } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { chatGroupInvitations, chatGroups, memberCampYears, profiles } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";
import { sendPush } from "@/lib/notifications/push";

interface ChatGroupData {
  platform: string;
  name: string;
  description: string;
  invite_link: string;
  role_required: string;
  requires_build_crew: boolean;
  requires_attending: boolean;
  is_active: boolean;
  display_order: number;
}

export async function createChatGroup(data: ChatGroupData): Promise<{ success: boolean; error?: string }> {
  const { orgId } = await requireAdminContext();

  await db.insert(chatGroups).values({
    platform: data.platform,
    name: data.name,
    description: data.description,
    inviteLink: data.invite_link,
    roleRequired: data.role_required,
    requiresBuildCrew: data.requires_build_crew,
    requiresAttending: data.requires_attending,
    isActive: data.is_active,
    displayOrder: data.display_order,
    orgId,
  });

  invalidate.adminChat();
  return { success: true };
}

export async function updateChatGroup(
  id: string,
  data: Partial<ChatGroupData>,
): Promise<{ success: boolean; error?: string }> {
  const { orgId } = await requireAdminContext();

  const setData: Record<string, unknown> = {};
  if (data.platform !== undefined) setData.platform = data.platform;
  if (data.name !== undefined) setData.name = data.name;
  if (data.description !== undefined) setData.description = data.description;
  if (data.invite_link !== undefined) setData.inviteLink = data.invite_link;
  if (data.role_required !== undefined) setData.roleRequired = data.role_required;
  if (data.requires_build_crew !== undefined) setData.requiresBuildCrew = data.requires_build_crew;
  if (data.requires_attending !== undefined) setData.requiresAttending = data.requires_attending;
  if (data.is_active !== undefined) setData.isActive = data.is_active;
  if (data.display_order !== undefined) setData.displayOrder = data.display_order;

  await db
    .update(chatGroups)
    .set(setData)
    .where(and(eq(chatGroups.id, id), eq(chatGroups.orgId, orgId)));

  invalidate.adminChat();
  return { success: true };
}

export async function deleteChatGroup(id: string): Promise<void> {
  const { orgId } = await requireAdminContext();

  await db.delete(chatGroups).where(and(eq(chatGroups.id, id), eq(chatGroups.orgId, orgId)));

  invalidate.adminChat();
}

// ============================================
// Invitation Actions
// ============================================

interface InviteMembersInput {
  chatGroupId: string;
  userIds: string[];
  sendEmail: boolean;
  sendPush: boolean;
}

export async function inviteMembersToChatGroup(input: InviteMembersInput) {
  const { orgId, profileId } = await requireAdminContext();

  // Get chat group details
  const chatGroup = await db.query.chatGroups.findFirst({
    where: and(eq(chatGroups.id, input.chatGroupId), eq(chatGroups.orgId, orgId)),
    columns: { id: true, name: true, platform: true, description: true, inviteLink: true },
  });

  if (!chatGroup) {
    logError(new Error("Chat group not found"), { action: "inviteMembersToChatGroup.fetchGroup" });
    return { error: "Chat group not found" };
  }

  // Get member details for notifications
  const members = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(inArray(profiles.id, input.userIds));

  // Insert invitations (upsert)
  for (const userId of input.userIds) {
    await db
      .insert(chatGroupInvitations)
      .values({
        chatGroupId: input.chatGroupId,
        userId,
        invitedByUserId: profileId,
        notificationSentEmail: input.sendEmail,
        notificationSentPush: input.sendPush,
        orgId,
      })
      .onConflictDoUpdate({
        target: [chatGroupInvitations.chatGroupId, chatGroupInvitations.userId],
        set: {
          invitedByUserId: profileId,
          notificationSentEmail: input.sendEmail,
          notificationSentPush: input.sendPush,
        },
      });
  }

  // Chat group invitation emails are handled by a third-party service.

  // Send push notifications
  if (input.sendPush && members.length > 0) {
    const userIdsForPush = members.map((m) => m.id);

    if (userIdsForPush.length > 0) {
      sendPush({
        userIds: userIdsForPush,
        title: `Join ${chatGroup.name}`,
        body: `You've been invited to join the ${chatGroup.name} chat group!`,
        category: "chat_group_invitation",
        data: { type: "chat_invitation", chat_group_id: chatGroup.id },
      }).catch(() => {
        // ignore notification errors — chat invite still succeeds
      });
    }
  }

  invalidate.adminChat();
  return { success: true, count: input.userIds.length };
}

export async function removeInvitation(chatGroupId: string, userId: string) {
  const { orgId } = await requireAdminContext();

  await db
    .delete(chatGroupInvitations)
    .where(
      and(
        eq(chatGroupInvitations.chatGroupId, chatGroupId),
        eq(chatGroupInvitations.userId, userId),
        eq(chatGroupInvitations.orgId, orgId),
      ),
    );

  invalidate.adminChat();
  return { success: true };
}

export async function fetchAvailableMembersForChat(chatGroupId: string, onlyAttending = false) {
  const { orgId } = await requireAdminContext();
  const currentYear = new Date().getFullYear();

  // Get already invited user IDs
  const existingInvitations = await db
    .select({ userId: chatGroupInvitations.userId })
    .from(chatGroupInvitations)
    .where(and(eq(chatGroupInvitations.chatGroupId, chatGroupId), eq(chatGroupInvitations.orgId, orgId)));

  const excludeIds = existingInvitations.map((i) => i.userId);

  // If filtering by attending, get attending user_ids first
  let attendingIds: string[] | null = null;
  if (onlyAttending) {
    const campYears = await db
      .select({ userId: memberCampYears.userId })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, orgId)));
    attendingIds = campYears.map((cy) => cy.userId);
  }

  // Query profiles
  const filterIds = attendingIds !== null ? attendingIds : undefined;
  if (attendingIds !== null && attendingIds.length === 0) {
    return { members: [] };
  }

  const allMembers = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email, status: profiles.status })
    .from(profiles)
    .where(
      and(
        eq(profiles.orgId, orgId),
        inArray(profiles.status, ["active", "approved"]),
        ...(filterIds ? [inArray(profiles.id, filterIds)] : []),
      ),
    )
    .orderBy(profiles.name);

  // Build attending set for the response
  const attendingSet = attendingIds ? new Set(attendingIds) : null;

  // Filter out already invited members
  const available = allMembers
    .filter((m) => !excludeIds.includes(m.id))
    .map((m) => ({
      ...m,
      name: m.name ?? "Unknown",
      is_attending: attendingSet ? attendingSet.has(m.id) : null,
    }));

  return { members: available };
}

export async function fetchInvitedMembers(chatGroupId: string) {
  const { orgId } = await requireAdminContext();

  const invitations = await db.query.chatGroupInvitations.findMany({
    where: and(eq(chatGroupInvitations.chatGroupId, chatGroupId), eq(chatGroupInvitations.orgId, orgId)),
    with: {
      profile_userId: { columns: { id: true, name: true, email: true } },
      profile_invitedByUserId: { columns: { name: true } },
    },
    orderBy: (inv, { desc }) => [desc(inv.invitedAt)],
  });

  // Remap relation names for backward compatibility with the UI
  const mapped = invitations.map((inv) => ({
    id: inv.id,
    user_id: inv.userId,
    invited_at: inv.invitedAt,
    notification_sent_email: inv.notificationSentEmail,
    notification_sent_push: inv.notificationSentPush,
    joined_at: inv.joinedAt,
    user: inv.profile_userId,
    invited_by: inv.profile_invitedByUserId,
  }));

  return { invitations: mapped };
}
