"use client";

import { useState } from "react";

import { Crown, Plus, Trash2, UserPlus } from "lucide-react";

import { addTeamMember, createTeam, deleteTeam, removeTeamMember } from "./actions";

interface TeamMember {
  id: string;
  role: string | null;
  user: { id: string; name: string | null; email: string } | null;
}

interface Team {
  id: string;
  name: string;
  color: string | null;
  mascot: string | null;
  members: TeamMember[];
}

interface Member {
  id: string;
  name: string | null;
  email: string;
}

interface TeamRosterProps {
  teams: Team[];
  allMembers: Member[];
}

export function TeamRoster({ teams, allMembers }: TeamRosterProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Get members already assigned to teams
  const assignedMemberIds = new Set(teams.flatMap((t) => t.members.map((m) => m.user?.id).filter(Boolean)));

  // Available members for assignment
  const availableMembers = allMembers.filter((m) => !assignedMemberIds.has(m.id));

  async function handleCreateTeam(formData: FormData) {
    setLoading(true);
    await createTeam(formData);
    setLoading(false);
    setShowAddForm(false);
  }

  async function handleDeleteTeam(teamId: string) {
    if (!confirm("Delete this team? Members will be unassigned.")) return;
    setLoading(true);
    await deleteTeam(teamId);
    setLoading(false);
  }

  async function handleAddMember(teamId: string, userId: string) {
    setLoading(true);
    await addTeamMember(teamId, userId);
    setLoading(false);
  }

  async function handleRemoveMember(memberId: string) {
    setLoading(true);
    await removeTeamMember(memberId);
    setLoading(false);
  }

  return (
    <div className="space-y-6">
      {/* Add Team Button */}
      <button type="button" onClick={() => setShowAddForm(!showAddForm)} className="btn btn-primary gap-2">
        <Plus className="h-4 w-4" />
        Create Team
      </button>

      {/* Add Team Form */}
      {showAddForm && (
        <div className="card bg-base-200">
          <div className="card-body">
            <h3 className="card-title">New Team</h3>
            <form action={handleCreateTeam} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="team-name">
                    Team Name
                  </label>
                  <input
                    id="team-name"
                    name="name"
                    placeholder="e.g. Tigers"
                    required
                    className="input input-bordered w-full"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="team-color">
                    Color
                  </label>
                  <input
                    id="team-color"
                    type="color"
                    name="color"
                    defaultValue="#FFD700"
                    className="input input-bordered h-10 w-full"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="team-mascot">
                    Team emoji
                  </label>
                  <input id="team-mascot" name="mascot" placeholder="🏆" className="input input-bordered w-full" />
                </fieldset>
              </div>
              <div className="flex gap-2">
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {loading ? "Creating..." : "Create Team"}
                </button>
                <button type="button" className="btn btn-outline" onClick={() => setShowAddForm(false)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Teams Grid */}
      {teams.length === 0 ? (
        <div className="card bg-base-200">
          <div className="card-body text-center text-base-content/60">
            <p>No teams created yet.</p>
            <p className="text-sm">Create teams to start building your roster.</p>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {teams.map((team) => (
            <div
              key={team.id}
              className={`card border-2 bg-base-100 ${selectedTeam === team.id ? "ring-2 ring-primary" : ""}`}
              style={{ borderColor: team.color ?? undefined }}
            >
              <div className="card-body">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    {team.color && <div className="h-6 w-6 rounded-full" style={{ backgroundColor: team.color }} />}
                    <div>
                      <h3 className="card-title text-base">{team.name}</h3>
                      {team.mascot && <span className="text-xl">{team.mascot}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTeam(team.id)}
                    className="btn btn-ghost btn-xs text-error"
                    disabled={loading}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                {/* Team Members */}
                <div className="mt-3">
                  <p className="mb-2 font-medium text-base-content/60 text-xs uppercase tracking-wide">
                    Members ({team.members.length})
                  </p>
                  <ul className="space-y-1">
                    {team.members.map((member) => (
                      <li key={member.id} className="flex items-center justify-between text-sm">
                        <span className="flex items-center gap-1">
                          {member.role === "captain" && <Crown className="h-3 w-3 text-warning" />}
                          {member.user?.name ?? "Unknown"}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member.id)}
                          className="text-error hover:text-error/80"
                          disabled={loading}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Add Member */}
                <div className="mt-3 border-t pt-3">
                  {selectedTeam === team.id ? (
                    <div className="space-y-2">
                      <select
                        className="select select-bordered select-sm w-full"
                        onChange={(e) => {
                          if (e.target.value) {
                            handleAddMember(team.id, e.target.value);
                            e.target.value = "";
                          }
                        }}
                        disabled={loading || availableMembers.length === 0}
                      >
                        <option value="">Select member...</option>
                        {availableMembers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm w-full"
                        onClick={() => setSelectedTeam(null)}
                      >
                        Done
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm w-full gap-1"
                      onClick={() => setSelectedTeam(team.id)}
                    >
                      <UserPlus className="h-3 w-3" />
                      Add Members
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
