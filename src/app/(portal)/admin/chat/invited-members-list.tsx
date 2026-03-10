"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

import { Bell, Check, Clock, Mail, Trash2, UserPlus } from "lucide-react";

interface Invitation {
  id: string;
  user_id: string;
  invited_at: string | null;
  notification_sent_email: boolean | null;
  notification_sent_push: boolean | null;
  joined_at: string | null;
  user: { id: string; name: string | null; email: string | null } | null;
  invited_by: { name: string | null } | null;
}

interface InvitedMembersListProps {
  chatGroupId: string;
  onInviteClick: () => void;
  fetchInvitedMembers: (chatGroupId: string) => Promise<{ invitations?: Invitation[]; error?: string }>;
  onRemoveInvitation: (
    chatGroupId: string,
    userId: string,
  ) => Promise<{ success: true; data: unknown } | { success: false; error: string }>;
}

export function InvitedMembersList({
  chatGroupId,
  onInviteClick,
  fetchInvitedMembers,
  onRemoveInvitation,
}: InvitedMembersListProps) {
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [removingId, setRemovingId] = useState<string | null>(null);

  const loadInvitations = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const result = await fetchInvitedMembers(chatGroupId);
    setIsLoading(false);

    if (result.error) {
      setError(result.error);
    } else if (result.invitations) {
      setInvitations(result.invitations);
    }
  }, [chatGroupId, fetchInvitedMembers]);

  useEffect(() => {
    loadInvitations();
  }, [loadInvitations]);

  async function handleRemove(userId: string) {
    setRemovingId(userId);
    startTransition(async () => {
      const result = await onRemoveInvitation(chatGroupId, userId);
      setRemovingId(null);

      if (result.success) {
        setInvitations((prev) => prev.filter((i) => i.user_id !== userId));
      } else if (!result.success) {
        setError(result.error);
      }
    });
  }

  const joinedCount = invitations.filter((i) => i.joined_at).length;
  const pendingCount = invitations.filter((i) => !i.joined_at).length;

  if (isLoading) {
    return (
      <div className="flex justify-center py-4">
        <span className="loading loading-spinner loading-sm" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="alert alert-error alert-sm">
          <span>{error}</span>
        </div>
      )}

      {/* Summary Stats */}
      <div className="flex items-center justify-between">
        <div className="flex gap-3 text-sm">
          <span className="flex items-center gap-1 text-success">
            <Check className="h-3 w-3" />
            {joinedCount} joined
          </span>
          <span className="flex items-center gap-1 text-warning">
            <Clock className="h-3 w-3" />
            {pendingCount} pending
          </span>
        </div>
        <button type="button" className="btn btn-primary btn-xs gap-1" onClick={onInviteClick}>
          <UserPlus className="h-3 w-3" />
          Invite
        </button>
      </div>

      {/* Invitations List */}
      {invitations.length === 0 ? (
        <p className="py-4 text-center text-base-content/60 text-sm">No members invited yet</p>
      ) : (
        <ul className="divide-y divide-base-200 rounded-lg border border-base-300">
          {invitations.map((invitation) => (
            <li key={invitation.id} className="flex items-center gap-3 px-3 py-2">
              {/* Status indicator */}
              {invitation.joined_at ? (
                <span className="badge badge-success badge-xs gap-1">
                  <Check className="h-2.5 w-2.5" />
                  Joined
                </span>
              ) : (
                <span className="badge badge-warning badge-xs gap-1">
                  <Clock className="h-2.5 w-2.5" />
                  Pending
                </span>
              )}

              {/* Member info */}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-sm">{invitation.user?.name || "Unknown"}</p>
                <p className="truncate text-base-content/50 text-xs">
                  {invitation.user?.email}
                  {invitation.invited_by?.name && ` • Invited by ${invitation.invited_by.name}`}
                </p>
              </div>

              {/* Notification indicators */}
              <div className="flex items-center gap-1">
                {invitation.notification_sent_email && (
                  <span className="tooltip" data-tip="Email sent">
                    <Mail className="h-3.5 w-3.5 text-base-content/40" />
                  </span>
                )}
                {invitation.notification_sent_push && (
                  <span className="tooltip" data-tip="Push sent">
                    <Bell className="h-3.5 w-3.5 text-base-content/40" />
                  </span>
                )}
              </div>

              {/* Remove button */}
              <button
                type="button"
                className="btn btn-ghost btn-xs text-error hover:text-error"
                onClick={() => handleRemove(invitation.user_id)}
                disabled={isPending && removingId === invitation.user_id}
                title="Remove invitation"
              >
                {isPending && removingId === invitation.user_id ? (
                  <span className="loading loading-spinner loading-xs" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
