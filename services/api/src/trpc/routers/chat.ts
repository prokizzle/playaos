import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import {
  chatGroupInvitations,
  chatGroups,
  memberCampYears,
  profiles,
} from "../../../../../packages/db/src/schema/schema.js";
import { NotFoundError } from "../../lib/errors.js";
import { protectedProcedure, router } from "../trpc.js";

/**
 * Chat router — chat group management, invitations, and member lookups.
 *
 * Source: src/app/(app)/(portal)/admin/chat/actions.ts
 */
export const chatRouter = router({
  /** Port from admin/chat/actions.ts — createChatGroup */
  createChatGroup: protectedProcedure
    .input(
      z.object({
        platform: z.string(),
        name: z.string(),
        description: z.string(),
        inviteLink: z.string(),
        roleRequired: z.string(),
        requiresBuildCrew: z.boolean(),
        requiresAttending: z.boolean(),
        isActive: z.boolean(),
        displayOrder: z.number(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.db.insert(chatGroups).values({
        platform: input.platform,
        name: input.name,
        description: input.description,
        inviteLink: input.inviteLink,
        roleRequired: input.roleRequired,
        requiresBuildCrew: input.requiresBuildCrew,
        requiresAttending: input.requiresAttending,
        isActive: input.isActive,
        displayOrder: input.displayOrder,
        orgId: ctx.orgId,
      });
    }),

  /** Port from admin/chat/actions.ts — updateChatGroup */
  updateChatGroup: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        platform: z.string().optional(),
        name: z.string().optional(),
        description: z.string().optional(),
        inviteLink: z.string().optional(),
        roleRequired: z.string().optional(),
        requiresBuildCrew: z.boolean().optional(),
        requiresAttending: z.boolean().optional(),
        isActive: z.boolean().optional(),
        displayOrder: z.number().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const { id, ...data } = input;

      const setData: Record<string, unknown> = {};
      if (data.platform !== undefined) setData.platform = data.platform;
      if (data.name !== undefined) setData.name = data.name;
      if (data.description !== undefined) setData.description = data.description;
      if (data.inviteLink !== undefined) setData.inviteLink = data.inviteLink;
      if (data.roleRequired !== undefined) setData.roleRequired = data.roleRequired;
      if (data.requiresBuildCrew !== undefined) setData.requiresBuildCrew = data.requiresBuildCrew;
      if (data.requiresAttending !== undefined) setData.requiresAttending = data.requiresAttending;
      if (data.isActive !== undefined) setData.isActive = data.isActive;
      if (data.displayOrder !== undefined) setData.displayOrder = data.displayOrder;

      if (Object.keys(setData).length === 0) return;

      await ctx.db
        .update(chatGroups)
        .set(setData)
        .where(and(eq(chatGroups.id, id), eq(chatGroups.orgId, ctx.orgId)));
    }),

  /** Port from admin/chat/actions.ts — deleteChatGroup */
  deleteChatGroup: protectedProcedure.input(z.object({ id: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.db.delete(chatGroups).where(and(eq(chatGroups.id, input.id), eq(chatGroups.orgId, ctx.orgId)));
  }),

  /** Port from admin/chat/actions.ts — inviteMembersToChatGroup */
  inviteMembersToChatGroup: protectedProcedure
    .input(
      z.object({
        chatGroupId: z.string(),
        userIds: z.array(z.string()),
        sendEmail: z.boolean(),
        sendPush: z.boolean(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Get chat group details
      const [chatGroup] = await ctx.db
        .select({
          id: chatGroups.id,
          name: chatGroups.name,
          platform: chatGroups.platform,
          description: chatGroups.description,
          inviteLink: chatGroups.inviteLink,
        })
        .from(chatGroups)
        .where(and(eq(chatGroups.id, input.chatGroupId), eq(chatGroups.orgId, ctx.orgId)))
        .limit(1);

      if (!chatGroup) {
        throw new NotFoundError("Chat group", input.chatGroupId);
      }

      // Insert invitations (upsert)
      for (const userId of input.userIds) {
        await ctx.db
          .insert(chatGroupInvitations)
          .values({
            chatGroupId: input.chatGroupId,
            userId,
            invitedByUserId: ctx.profileId,
            notificationSentEmail: input.sendEmail,
            notificationSentPush: input.sendPush,
            orgId: ctx.orgId,
          })
          .onConflictDoUpdate({
            target: [chatGroupInvitations.chatGroupId, chatGroupInvitations.userId],
            set: {
              invitedByUserId: ctx.profileId,
              notificationSentEmail: input.sendEmail,
              notificationSentPush: input.sendPush,
            },
          });
      }

      // TODO: Push notification sending deferred to integration phase (OneSignal/SNS)

      return { count: input.userIds.length };
    }),

  /** Port from admin/chat/actions.ts — removeInvitation */
  removeInvitation: protectedProcedure
    .input(z.object({ chatGroupId: z.string(), userId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.db
        .delete(chatGroupInvitations)
        .where(
          and(
            eq(chatGroupInvitations.chatGroupId, input.chatGroupId),
            eq(chatGroupInvitations.userId, input.userId),
            eq(chatGroupInvitations.orgId, ctx.orgId),
          ),
        );
    }),

  /** Port from admin/chat/actions.ts — fetchAvailableMembersForChat */
  fetchAvailableMembersForChat: protectedProcedure
    .input(
      z.object({
        chatGroupId: z.string(),
        onlyAttending: z.boolean().optional(),
      }),
    )
    .query(async ({ input, ctx }) => {
      const currentYear = new Date().getFullYear();

      // Get already invited user IDs
      const existingInvitations = await ctx.db
        .select({ userId: chatGroupInvitations.userId })
        .from(chatGroupInvitations)
        .where(and(eq(chatGroupInvitations.chatGroupId, input.chatGroupId), eq(chatGroupInvitations.orgId, ctx.orgId)));

      const excludeIds = new Set(existingInvitations.map((i) => i.userId));

      // If filtering by attending, get attending user_ids first
      let attendingIds: string[] | null = null;
      if (input.onlyAttending) {
        const campYearRows = await ctx.db
          .select({ userId: memberCampYears.userId })
          .from(memberCampYears)
          .where(and(eq(memberCampYears.year, currentYear), eq(memberCampYears.orgId, ctx.orgId)));
        attendingIds = campYearRows.map((cy) => cy.userId);
      }

      if (attendingIds !== null && attendingIds.length === 0) {
        return { members: [] };
      }

      const allMembers = await ctx.db
        .select({ id: profiles.id, name: profiles.name, email: profiles.email, status: profiles.status })
        .from(profiles)
        .where(
          and(
            eq(profiles.orgId, ctx.orgId),
            inArray(profiles.status, ["active", "approved"]),
            ...(attendingIds ? [inArray(profiles.id, attendingIds)] : []),
          ),
        )
        .orderBy(profiles.name);

      const attendingSet = attendingIds ? new Set(attendingIds) : null;

      const available = allMembers
        .filter((m) => !excludeIds.has(m.id))
        .map((m) => ({
          ...m,
          name: m.name ?? "Unknown",
          is_attending: attendingSet ? attendingSet.has(m.id) : null,
        }));

      return { members: available };
    }),

  /** Port from admin/chat/actions.ts — fetchInvitedMembers */
  fetchInvitedMembers: protectedProcedure.input(z.object({ chatGroupId: z.string() })).query(async ({ input, ctx }) => {
    // Fetch invitations with a join to get user and inviter names
    const invitations = await ctx.db
      .select({
        id: chatGroupInvitations.id,
        userId: chatGroupInvitations.userId,
        invitedAt: chatGroupInvitations.invitedAt,
        notificationSentEmail: chatGroupInvitations.notificationSentEmail,
        notificationSentPush: chatGroupInvitations.notificationSentPush,
        joinedAt: chatGroupInvitations.joinedAt,
        invitedByUserId: chatGroupInvitations.invitedByUserId,
        userName: profiles.name,
        userEmail: profiles.email,
      })
      .from(chatGroupInvitations)
      .innerJoin(profiles, eq(chatGroupInvitations.userId, profiles.id))
      .where(and(eq(chatGroupInvitations.chatGroupId, input.chatGroupId), eq(chatGroupInvitations.orgId, ctx.orgId)));

    // Resolve inviter names
    const inviterIds = [...new Set(invitations.filter((i) => i.invitedByUserId).map((i) => i.invitedByUserId!))];
    const inviters =
      inviterIds.length > 0
        ? await ctx.db
            .select({ id: profiles.id, name: profiles.name })
            .from(profiles)
            .where(inArray(profiles.id, inviterIds))
        : [];
    const inviterMap = new Map(inviters.map((i) => [i.id, i.name]));

    return {
      invitations: invitations.map((inv) => ({
        id: inv.id,
        user_id: inv.userId,
        invited_at: inv.invitedAt,
        notification_sent_email: inv.notificationSentEmail,
        notification_sent_push: inv.notificationSentPush,
        joined_at: inv.joinedAt,
        user: { id: inv.userId, name: inv.userName, email: inv.userEmail },
        invited_by: inv.invitedByUserId ? { name: inviterMap.get(inv.invitedByUserId) ?? null } : null,
      })),
    };
  }),
});
