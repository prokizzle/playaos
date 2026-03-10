"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { Bell, CheckSquare, Mail, Search, Square, UserPlus, Users } from "lucide-react";

interface Member {
  id: string;
  name: string | null;
  email: string | null;
  status: string | null;
  is_attending?: boolean | null;
}

interface InviteMembersModalProps {
  chatGroupId: string | null;
  chatGroupName: string;
  onClose: () => void;
  onInvite: (input: {
    chatGroupId: string;
    userIds: string[];
    sendEmail: boolean;
    sendPush: boolean;
  }) => Promise<{ success: true; data: { count: number } } | { success: false; error: string }>;
  fetchAvailableMembers: (
    chatGroupId: string,
    onlyAttending: boolean,
  ) => Promise<{ members?: Member[]; error?: string }>;
}

export function InviteMembersModal({
  chatGroupId,
  chatGroupName,
  onClose,
  onInvite,
  fetchAvailableMembers,
}: InviteMembersModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [filteredMembers, setFilteredMembers] = useState<Member[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyAttending, setOnlyAttending] = useState(true);
  const [sendEmailNotification, setSendEmailNotification] = useState(true);
  const [sendPushNotification, setSendPushNotification] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    if (!chatGroupId) return;

    setIsLoading(true);
    setError(null);
    const result = await fetchAvailableMembers(chatGroupId, onlyAttending);
    setIsLoading(false);

    if (result.error) {
      setError(result.error);
    } else if (result.members) {
      setMembers(result.members);
    }
  }, [chatGroupId, onlyAttending, fetchAvailableMembers]);

  // Show dialog when chatGroupId is provided
  useEffect(() => {
    if (chatGroupId && dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal();
      setSelectedIds(new Set());
      setSuccessMessage(null);
      loadMembers();
    }
    if (!chatGroupId && dialogRef.current?.open) {
      dialogRef.current.close();
    }
  }, [chatGroupId, loadMembers]);

  // Reload when filter changes (loadMembers changes when onlyAttending changes)
  useEffect(() => {
    if (chatGroupId) {
      loadMembers();
    }
  }, [chatGroupId, loadMembers]);

  // Filter members based on search
  useEffect(() => {
    let result = members;

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter((m) => m.name?.toLowerCase().includes(query) || m.email?.toLowerCase().includes(query));
    }

    setFilteredMembers(result);
  }, [members, searchQuery]);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function selectAll() {
    setSelectedIds(new Set(filteredMembers.map((m) => m.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function handleInvite() {
    if (!chatGroupId || selectedIds.size === 0) return;

    setError(null);
    setSuccessMessage(null);

    startTransition(async () => {
      const result = await onInvite({
        chatGroupId,
        userIds: Array.from(selectedIds),
        sendEmail: sendEmailNotification,
        sendPush: sendPushNotification,
      });

      if (result.success) {
        setSuccessMessage(`Invited ${result.data.count} member${result.data.count !== 1 ? "s" : ""}`);
        setSelectedIds(new Set());
        // Reload to remove newly invited members from the list
        loadMembers();
      } else if (!result.success) {
        setError(result.error);
      }
    });
  }

  function handleClose() {
    setSearchQuery("");
    setMembers([]);
    setSelectedIds(new Set());
    setError(null);
    setSuccessMessage(null);
    dialogRef.current?.close();
    onClose();
  }

  if (!chatGroupId) return null;

  return (
    <dialog ref={dialogRef} className="modal">
      <div className="modal-box max-w-lg">
        <h3 className="mb-2 font-bold text-lg">Invite Members</h3>
        <p className="mb-4 text-base-content/60 text-sm">
          Invite members to <strong>{chatGroupName}</strong>
        </p>

        {error && (
          <div className="alert alert-error mb-4">
            <span>{error}</span>
          </div>
        )}

        {successMessage && (
          <div className="alert alert-success mb-4">
            <span>{successMessage}</span>
          </div>
        )}

        {/* Search and Filter */}
        <div className="mb-4 space-y-3">
          <div className="relative">
            <Search className="-translate-y-1/2 absolute top-1/2 left-3 h-4 w-4 text-base-content/40" />
            <input
              type="text"
              placeholder="Search by name or email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="input input-bordered w-full pl-10"
            />
          </div>

          <div className="flex items-center justify-between">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={onlyAttending}
                onChange={(e) => setOnlyAttending(e.target.checked)}
                className="checkbox checkbox-sm checkbox-primary"
              />
              <span className="text-sm">Only attending this year</span>
            </label>

            <div className="flex gap-2">
              <button type="button" className="btn btn-ghost btn-xs" onClick={selectAll}>
                <CheckSquare className="h-3 w-3" />
                All
              </button>
              <button type="button" className="btn btn-ghost btn-xs" onClick={clearSelection}>
                <Square className="h-3 w-3" />
                Clear
              </button>
            </div>
          </div>
        </div>

        {/* Member List */}
        <div className="max-h-64 overflow-y-auto rounded-lg border border-base-300">
          {isLoading ? (
            <div className="flex justify-center py-8">
              <span className="loading loading-spinner loading-md" />
            </div>
          ) : filteredMembers.length === 0 ? (
            <p className="py-8 text-center text-base-content/60">
              {searchQuery ? "No members match your search" : "No available members to invite"}
            </p>
          ) : (
            <ul className="divide-y divide-base-200">
              {filteredMembers.map((member) => (
                <li key={member.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-base-200">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(member.id)}
                      onChange={() => toggleSelect(member.id)}
                      className="checkbox checkbox-sm checkbox-primary"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{member.name}</p>
                      {member.email && <p className="truncate text-base-content/60 text-xs">{member.email}</p>}
                    </div>
                    {member.is_attending && <span className="badge badge-info badge-xs">Attending</span>}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Stats */}
        {!isLoading && members.length > 0 && (
          <p className="mt-2 text-base-content/50 text-xs">
            {selectedIds.size} selected of {filteredMembers.length} members
          </p>
        )}

        {/* Notification Options */}
        <div className="mt-4 rounded-lg bg-base-200 p-3">
          <p className="mb-2 font-medium text-sm">Notify invited members:</p>
          <div className="flex gap-4">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={sendEmailNotification}
                onChange={(e) => setSendEmailNotification(e.target.checked)}
                className="checkbox checkbox-sm"
              />
              <Mail className="h-4 w-4" />
              <span className="text-sm">Email</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={sendPushNotification}
                onChange={(e) => setSendPushNotification(e.target.checked)}
                className="checkbox checkbox-sm"
              />
              <Bell className="h-4 w-4" />
              <span className="text-sm">Push</span>
            </label>
          </div>
        </div>

        {/* Actions */}
        <div className="modal-action">
          <button type="button" className="btn" onClick={handleClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary gap-2"
            onClick={handleInvite}
            disabled={selectedIds.size === 0 || isPending}
          >
            {isPending ? <span className="loading loading-spinner loading-sm" /> : <UserPlus className="h-4 w-4" />}
            Invite {selectedIds.size > 0 ? `(${selectedIds.size})` : ""}
          </button>
        </div>
      </div>

      <form method="dialog" className="modal-backdrop">
        <button type="submit" onClick={handleClose}>
          close
        </button>
      </form>
    </dialog>
  );
}

// Trigger button for opening the modal
interface InviteMembersButtonProps {
  chatGroup: { id: string; name: string };
  invitationCount: number;
  onClick: () => void;
}

export function InviteMembersButton({ invitationCount, onClick }: InviteMembersButtonProps) {
  return (
    <button type="button" className="btn btn-ghost btn-sm gap-1" onClick={onClick} title="Manage invitations">
      <Users className="h-4 w-4" />
      {invitationCount > 0 && <span className="badge badge-primary badge-xs">{invitationCount}</span>}
    </button>
  );
}
