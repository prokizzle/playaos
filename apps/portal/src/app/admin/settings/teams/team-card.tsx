"use client";

import { useState, useTransition } from "react";

import { Button } from "@playaos/ui-kit";
import { Pencil, Shield, Star, Trash2, UserMinus, UserPlus, X } from "lucide-react";

import { addTeamMember, deleteTeam, removeTeamMember, updateTeam, updateTeamMemberRole } from "./actions";

interface TeamMember {
  id: string;
  userId: string;
  name: string;
  email: string | null;
  role: string;
}

interface Team {
  id: string;
  name: string;
  description: string | null;
  responsibilities: string | null;
  members: TeamMember[];
}

interface ActiveMember {
  id: string;
  name: string;
  email: string | null;
}

interface TeamCardProps {
  team: Team;
  activeMembers: ActiveMember[];
  /** The event scope the page rendered (ADR-132); every action re-authorizes it. */
  scopeToken: string;
}

export function TeamCard({ team, activeMembers, scopeToken }: TeamCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isAddingMember, setIsAddingMember] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [isPending, startTransition] = useTransition();

  const assignedUserIds = new Set(team.members.map((m) => m.userId));
  const availableMembers = activeMembers.filter(
    (m) =>
      !assignedUserIds.has(m.id) &&
      (memberSearch === "" ||
        m.name.toLowerCase().includes(memberSearch.toLowerCase()) ||
        (m.email ?? "").toLowerCase().includes(memberSearch.toLowerCase())),
  );

  const leads = team.members.filter((m) => m.role === "lead");
  const members = team.members.filter((m) => m.role === "member");

  function handleUpdate(formData: FormData) {
    startTransition(async () => {
      const result = await updateTeam(scopeToken, team.id, formData);
      if (result.success) setIsEditing(false);
    });
  }

  function handleDelete() {
    if (!confirm(`Delete team "${team.name}"? This will remove all member assignments.`)) return;
    startTransition(async () => {
      await deleteTeam(scopeToken, team.id);
    });
  }

  function handleAddMember(userId: string, role: string) {
    startTransition(async () => {
      const result = await addTeamMember(scopeToken, team.id, userId, role);
      if (result.success) {
        setMemberSearch("");
        setIsAddingMember(false);
      }
    });
  }

  function handleRemoveMember(memberId: string) {
    startTransition(async () => {
      await removeTeamMember(scopeToken, memberId);
    });
  }

  function handleToggleRole(memberId: string, currentRole: string) {
    const newRole = currentRole === "lead" ? "member" : "lead";
    startTransition(async () => {
      await updateTeamMemberRole(scopeToken, memberId, newRole);
    });
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        {isEditing ? (
          <form action={handleUpdate} className="space-y-3">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`name-${team.id}`}>
                Team Name
              </label>
              <input
                id={`name-${team.id}`}
                name="name"
                defaultValue={team.name}
                className="input input-bordered w-full bg-base-200"
                required
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`desc-${team.id}`}>
                Description
              </label>
              <input
                id={`desc-${team.id}`}
                name="description"
                defaultValue={team.description ?? ""}
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`resp-${team.id}`}>
                Responsibilities
              </label>
              <textarea
                id={`resp-${team.id}`}
                name="responsibilities"
                defaultValue={team.responsibilities ?? ""}
                className="textarea textarea-bordered w-full bg-base-200"
                rows={3}
              />
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="sm" type="submit" loading={isPending}>
                {isPending ? <span className="loading loading-spinner loading-xs" /> : "Save"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setIsEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="card-title text-lg">{team.name}</h2>
                {team.description && <p className="mt-1 text-base-content/70 text-sm">{team.description}</p>}
              </div>
              <div className="flex shrink-0 gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="btn-square"
                  onClick={() => setIsEditing(true)}
                  title="Edit team"
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="btn-square text-error"
                  loading={isPending}
                  onClick={handleDelete}
                  title="Delete team"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {team.responsibilities && (
              <div className="mt-2">
                <div className="font-medium text-base-content/50 text-xs uppercase tracking-wider">
                  Responsibilities
                </div>
                <p className="mt-1 whitespace-pre-line text-sm">{team.responsibilities}</p>
              </div>
            )}
          </>
        )}

        {/* Team Members */}
        <div className="mt-4 border-t pt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-sm">Members ({team.members.length})</span>
            <Button variant="ghost" size="xs" className="gap-1" onClick={() => setIsAddingMember(!isAddingMember)}>
              {isAddingMember ? <X className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />}
              {isAddingMember ? "Cancel" : "Add"}
            </Button>
          </div>

          {/* Add member search */}
          {isAddingMember && (
            <div className="mb-3 space-y-2">
              <input
                type="text"
                placeholder="Search members..."
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                className="input input-bordered input-sm w-full bg-base-200"
              />
              {memberSearch.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded border border-base-300">
                  {availableMembers.length === 0 ? (
                    <div className="p-2 text-center text-base-content/60 text-xs">No matching members</div>
                  ) : (
                    availableMembers.slice(0, 8).map((member) => (
                      <div
                        key={member.id}
                        className="flex flex-col gap-2 p-2 hover:bg-base-200 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="font-medium text-sm">{member.name}</div>
                          <div className="text-base-content/60 text-xs">{member.email ?? "No email on file"}</div>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <Button
                            variant="outline"
                            size="xs"
                            loading={isPending}
                            onClick={() => handleAddMember(member.id, "member")}
                          >
                            Member
                          </Button>
                          <Button
                            variant="primary"
                            size="xs"
                            loading={isPending}
                            onClick={() => handleAddMember(member.id, "lead")}
                          >
                            Lead
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* Leads */}
          {leads.length > 0 && (
            <div className="space-y-1">
              {leads.map((m) => (
                <MemberRow
                  key={m.id}
                  member={m}
                  isPending={isPending}
                  onRemove={handleRemoveMember}
                  onToggleRole={handleToggleRole}
                />
              ))}
            </div>
          )}

          {/* Members */}
          {members.length > 0 && (
            <div className="space-y-1">
              {members.map((m) => (
                <MemberRow
                  key={m.id}
                  member={m}
                  isPending={isPending}
                  onRemove={handleRemoveMember}
                  onToggleRole={handleToggleRole}
                />
              ))}
            </div>
          )}

          {team.members.length === 0 && !isAddingMember && (
            <div className="py-4 text-center text-base-content/50 text-sm">No members assigned</div>
          )}
        </div>
      </div>
    </div>
  );
}

function MemberRow({
  member,
  isPending,
  onRemove,
  onToggleRole,
}: {
  member: TeamMember;
  isPending: boolean;
  onRemove: (id: string) => void;
  onToggleRole: (id: string, role: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded p-1.5 hover:bg-base-200 sm:flex-nowrap">
      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 font-bold text-primary text-xs">
        {member.name.charAt(0)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate font-medium text-sm">{member.name}</span>
          {member.role === "lead" && (
            <span className="badge badge-primary badge-sm gap-0.5 whitespace-nowrap">
              <Star className="h-2.5 w-2.5" />
              Lead
            </span>
          )}
        </div>
      </div>
      <div className="flex shrink-0 gap-0.5">
        <Button
          variant="ghost"
          size="xs"
          className="btn-square"
          loading={isPending}
          onClick={() => onToggleRole(member.id, member.role)}
          title={member.role === "lead" ? "Demote to member" : "Promote to lead"}
        >
          <Shield className="h-3 w-3" />
        </Button>
        <Button
          variant="ghost"
          size="xs"
          className="btn-square text-error"
          loading={isPending}
          onClick={() => onRemove(member.id)}
          title="Remove from team"
        >
          <UserMinus className="h-3 w-3" />
        </Button>
      </div>
    </div>
  );
}
