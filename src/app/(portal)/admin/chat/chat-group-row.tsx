"use client";

import { useState } from "react";

import { ChevronDown, ChevronRight, ExternalLink, Trash2 } from "lucide-react";

import { ChatGroupForm } from "./chat-group-form";
import { InviteMembersButton, InviteMembersModal } from "./invite-members-modal";
import { InvitedMembersList } from "./invited-members-list";

interface ChatGroup {
  id: string;
  name: string;
  description: string | null;
  platform: string;
  invite_link: string;
  role_required: string | null;
  requires_build_crew: boolean | null;
  requires_attending: boolean | null;
  is_active: boolean | null;
  display_order: number | null;
}

interface ChatGroupRowProps {
  group: ChatGroup;
  accessCount: number;
  invitationCount: number;
  platformLabel: string;
  actions: {
    deleteChatGroup: (id: string) => Promise<void>;
    inviteMembersToChatGroup: (input: {
      chatGroupId: string;
      userIds: string[];
      sendEmail: boolean;
      sendPush: boolean;
    }) => Promise<{ error?: string; success?: boolean; count?: number }>;
    fetchAvailableMembersForChat: (
      chatGroupId: string,
      onlyAttending: boolean,
    ) => Promise<{
      members?: Array<{
        id: string;
        name: string;
        email: string | null;
        status: string | null;
        is_attending?: boolean | null;
      }>;
      error?: string;
    }>;
    fetchInvitedMembers: (chatGroupId: string) => Promise<{
      invitations?: Array<{
        id: string;
        user_id: string;
        invited_at: string | null;
        notification_sent_email: boolean | null;
        notification_sent_push: boolean | null;
        joined_at: string | null;
        user: { id: string; name: string | null; email: string | null } | null;
        invited_by: { name: string | null } | null;
      }>;
      error?: string;
    }>;
    removeInvitation: (chatGroupId: string, userId: string) => Promise<{ error?: string; success?: boolean }>;
  };
}

export function ChatGroupRow({ group, accessCount, invitationCount, platformLabel, actions }: ChatGroupRowProps) {
  const [showMembers, setShowMembers] = useState(false);
  const [inviteModalGroup, setInviteModalGroup] = useState<{ id: string; name: string } | null>(null);

  return (
    <>
      <tr className={showMembers ? "border-b-0" : ""}>
        <td>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => setShowMembers(!showMembers)}
              title={showMembers ? "Hide members" : "Show members"}
            >
              {showMembers ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            <div>
              <div className="font-medium">{group.name}</div>
              {group.description && (
                <div className="max-w-xs truncate text-base-content/60 text-sm">{group.description}</div>
              )}
            </div>
          </div>
        </td>
        <td>
          <span className="badge badge-outline">{platformLabel}</span>
        </td>
        <td>
          <div className="flex flex-wrap gap-1">
            {group.role_required && <span className="badge badge-secondary text-xs">{group.role_required}</span>}
            {group.requires_build_crew && <span className="badge badge-warning badge-sm">Build Crew</span>}
            {group.requires_attending && <span className="badge badge-info badge-sm">Attending</span>}
          </div>
        </td>
        <td>
          <span className="badge badge-ghost">{accessCount}</span>
        </td>
        <td>
          {group.is_active ? (
            <span className="badge badge-success">Active</span>
          ) : (
            <span className="badge badge-ghost">Inactive</span>
          )}
        </td>
        <td>
          <div className="flex gap-2">
            <InviteMembersButton
              chatGroup={group}
              invitationCount={invitationCount}
              onClick={() => setInviteModalGroup({ id: group.id, name: group.name })}
            />
            <ChatGroupForm editGroup={group} />
            <a href={group.invite_link} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
              <ExternalLink className="h-4 w-4" />
            </a>
            <form action={actions.deleteChatGroup.bind(null, group.id)}>
              <button type="submit" className="btn btn-ghost btn-sm text-error hover:text-error">
                <Trash2 className="h-4 w-4" />
              </button>
            </form>
          </div>
        </td>
      </tr>

      {/* Expanded members section */}
      {showMembers && (
        <tr>
          <td colSpan={6} className="bg-base-200/50 px-8 py-4">
            <InvitedMembersList
              chatGroupId={group.id}
              onInviteClick={() => setInviteModalGroup({ id: group.id, name: group.name })}
              fetchInvitedMembers={actions.fetchInvitedMembers}
              onRemoveInvitation={actions.removeInvitation}
            />
          </td>
        </tr>
      )}

      {/* Invite modal */}
      <InviteMembersModal
        chatGroupId={inviteModalGroup?.id ?? null}
        chatGroupName={inviteModalGroup?.name ?? ""}
        onClose={() => setInviteModalGroup(null)}
        onInvite={actions.inviteMembersToChatGroup}
        fetchAvailableMembers={actions.fetchAvailableMembersForChat}
      />
    </>
  );
}
