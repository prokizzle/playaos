"use server";

import { invalidate } from "@/lib/cache";
import { sendEmail } from "@/lib/email/client";
import { ChatGroupInvitationEmail } from "@/lib/email/templates/chat-group-invitation";
import { logError } from "@/lib/errors/logger";
import { pushNoop, sendPush } from "@/lib/notifications/push";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createClient, createServiceClient } from "@/lib/supabase/server";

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

export async function createChatGroup(data: ChatGroupData) {
  const supabase = createServiceClient();

  const { error } = await supabase.from("chat_groups").insert(data);

  if (error) {
    logError(error, { action: "createChatGroup" });
    return { error: error.message };
  }

  invalidate.adminChat();
  return { success: true };
}

export async function updateChatGroup(id: string, data: Partial<ChatGroupData>) {
  const supabase = createServiceClient();

  const { error } = await supabase.from("chat_groups").update(data).eq("id", id);

  if (error) {
    logError(error, { action: "updateChatGroup" });
    return { error: error.message };
  }

  invalidate.adminChat();
  return { success: true };
}

export async function deleteChatGroup(id: string): Promise<void> {
  const supabase = createServiceClient();

  const { error } = await supabase.from("chat_groups").delete().eq("id", id);

  if (error) {
    logError(error, { action: "deleteChatGroup" });
    return;
  }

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
  const supabase = createServiceClient();
  const userSupabase = await createClient();

  // Get current user (the inviter)
  const {
    data: { user },
  } = await userSupabase.auth.getUser();
  if (!user) {
    return { error: "Not authenticated" };
  }

  // Get chat group details
  const { data: chatGroup, error: groupError } = await supabase
    .from("chat_groups")
    .select("id, name, platform, description, invite_link")
    .eq("id", input.chatGroupId)
    .single();

  if (groupError || !chatGroup) {
    logError(groupError, { action: "inviteMembersToChatGroup.fetchGroup" });
    return { error: "Chat group not found" };
  }

  // Get inviter's name
  const { data: inviterProfile } = await supabase.from("profiles").select("name").eq("id", user.id).single();

  // Get member details for notifications
  const { data: members, error: membersError } = await supabase
    .from("profiles")
    .select("id, name, email, onesignal_subscription_id")
    .in("id", input.userIds);

  if (membersError) {
    logError(membersError, { action: "inviteMembersToChatGroup.fetchMembers" });
    return { error: "Failed to fetch member details" };
  }

  // Insert invitations
  const invitations = input.userIds.map((userId) => ({
    chat_group_id: input.chatGroupId,
    user_id: userId,
    invited_by_user_id: user.id,
    notification_sent_email: input.sendEmail,
    notification_sent_push: input.sendPush,
  }));

  const { error: insertError } = await supabase
    .from("chat_group_invitations")
    .upsert(invitations, { onConflict: "chat_group_id,user_id" });

  if (insertError) {
    logError(insertError, { action: "inviteMembersToChatGroup.createInvitations" });
    return { error: insertError.message };
  }

  // Send email notifications
  if (input.sendEmail && members) {
    const platformLabel = getPlatformLabel(chatGroup.platform);
    for (const member of members) {
      if (!member.email) continue;

      const firstName = member.name?.split(" ")[0] || "Camper";
      const { subject, baseContent, templateContent } = await getEmailSendProps(
        "chat_group_invitation",
        {
          firstName,
          groupName: chatGroup.name,
          platform: chatGroup.platform,
          platformLabel,
          description: chatGroup.description ?? "",
          inviteLink: chatGroup.invite_link,
          invitedByName: inviterProfile?.name ?? "",
        },
        { defaultSubject: `Join ${chatGroup.name} on ${platformLabel}` },
      );
      await sendEmail({
        to: member.email,
        subject,
        react: ChatGroupInvitationEmail({
          firstName,
          groupName: chatGroup.name,
          platform: chatGroup.platform,
          description: chatGroup.description,
          inviteLink: chatGroup.invite_link,
          invitedByName: inviterProfile?.name ?? undefined,
          content: templateContent,
          baseContent,
        }),
        memberId: member.id,
        emailType: "chat_group_invitation",
      });
    }
  }

  // Send push notifications
  if (input.sendPush && members) {
    const userIdsForPush = members.map((m) => m.id);

    if (userIdsForPush.length > 0) {
      sendPush({
        userIds: userIdsForPush,
        title: `Join ${chatGroup.name}`,
        body: `You've been invited to join the ${chatGroup.name} chat group!`,
        category: "chat_group_invitation",
        data: { type: "chat_invitation", chat_group_id: chatGroup.id },
      }).catch(pushNoop);
    }
  }

  invalidate.adminChat();
  return { success: true, count: input.userIds.length };
}

export async function removeInvitation(chatGroupId: string, userId: string) {
  const supabase = createServiceClient();

  const { error } = await supabase
    .from("chat_group_invitations")
    .delete()
    .eq("chat_group_id", chatGroupId)
    .eq("user_id", userId);

  if (error) {
    logError(error, { action: "removeInvitation" });
    return { error: error.message };
  }

  invalidate.adminChat();
  return { success: true };
}

export async function fetchAvailableMembersForChat(chatGroupId: string, onlyAttending = false) {
  const supabase = createServiceClient();
  const currentYear = new Date().getFullYear();

  // Get already invited user IDs
  const { data: existingInvitations } = await supabase
    .from("chat_group_invitations")
    .select("user_id")
    .eq("chat_group_id", chatGroupId);

  const excludeIds = existingInvitations?.map((i) => i.user_id) || [];

  // If filtering by attending, get attending user_ids first
  let attendingIds: string[] | null = null;
  if (onlyAttending) {
    const { data: campYears } = await supabase.from("member_camp_years").select("user_id").eq("year", currentYear);
    attendingIds = campYears?.map((cy) => cy.user_id) ?? [];
  }

  // Query profiles
  let query = supabase
    .from("profiles")
    .select("id, name, email, status")
    .in("status", ["active", "approved"])
    .order("name");

  if (attendingIds !== null) {
    if (attendingIds.length === 0) {
      return { members: [] };
    }
    query = query.in("id", attendingIds);
  }

  const { data: members, error } = await query;

  if (error) {
    logError(error, { action: "fetchAvailableMembersForChat" });
    return { error: error.message };
  }

  // Build attending set for the response
  const attendingSet = attendingIds ? new Set(attendingIds) : null;

  // Filter out already invited members
  const available =
    members
      ?.filter((m) => !excludeIds.includes(m.id))
      .map((m) => ({
        ...m,
        name: m.name ?? "Unknown",
        is_attending: attendingSet ? attendingSet.has(m.id) : null,
      })) || [];

  return { members: available };
}

export async function fetchInvitedMembers(chatGroupId: string) {
  const supabase = createServiceClient();

  const { data: invitations, error } = await supabase
    .from("chat_group_invitations")
    .select(
      `
      id,
      user_id,
      invited_at,
      notification_sent_email,
      notification_sent_push,
      joined_at,
      user:profiles!user_id(id, name, email),
      invited_by:profiles!invited_by_user_id(name)
    `,
    )
    .eq("chat_group_id", chatGroupId)
    .order("invited_at", { ascending: false });

  if (error) {
    logError(error, { action: "fetchInvitedMembers" });
    return { error: error.message };
  }

  return { invitations };
}

function getPlatformLabel(platform: string): string {
  const labels: Record<string, string> = {
    whatsapp: "WhatsApp",
    telegram: "Telegram",
    discord: "Discord",
    signal: "Signal",
  };
  return labels[platform] || platform;
}
