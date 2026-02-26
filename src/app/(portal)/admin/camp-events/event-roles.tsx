"use client";

import { useState } from "react";

import { Camera, ClipboardList, Flag, Mic, Plus, Trash2 } from "lucide-react";

import { assignRole, removeRole } from "./actions";

interface Role {
  id: string;
  role_type: string;
  notes: string | null;
  user: { id: string; name: string | null } | null;
  event: { id: string; name: string } | null;
}

interface Event {
  id: string;
  name: string;
}

interface Member {
  id: string;
  name: string | null;
}

interface EventRolesProps {
  roles: Role[];
  events: Event[];
  allMembers: Member[];
}

const roleTypes = [
  { type: "mc", label: "MC", icon: Mic, description: "Event announcer" },
  { type: "referee", label: "Referee", icon: Flag, description: "Rules enforcement" },
  { type: "scorekeeper", label: "Scorekeeper", icon: ClipboardList, description: "Score tracking" },
  { type: "photographer", label: "Photographer", icon: Camera, description: "Event photos" },
] as const;

export function EventRoles({ roles, events, allMembers }: EventRolesProps) {
  const [showAddForm, setShowAddForm] = useState(false);
  const [loading, setLoading] = useState(false);

  // Group roles by type
  const rolesByType = roleTypes.map(({ type, label, icon, description }) => ({
    type,
    label,
    icon,
    description,
    roles: roles.filter((r) => r.role_type === type),
  }));

  async function handleAssignRole(formData: FormData) {
    setLoading(true);
    await assignRole(formData);
    setLoading(false);
    setShowAddForm(false);
  }

  async function handleRemoveRole(roleId: string) {
    setLoading(true);
    await removeRole(roleId);
    setLoading(false);
  }

  return (
    <div className="space-y-6">
      {/* Add Role Button */}
      <button type="button" onClick={() => setShowAddForm(!showAddForm)} className="btn btn-primary gap-2">
        <Plus className="h-4 w-4" />
        Assign Role
      </button>

      {/* Add Role Form */}
      {showAddForm && (
        <div className="card bg-base-200">
          <div className="card-body">
            <h3 className="card-title">Assign Role</h3>
            <form action={handleAssignRole} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="role-type">
                    Role Type
                  </label>
                  <select id="role-type" name="role_type" className="select select-bordered w-full" required>
                    {roleTypes.map(({ type, label }) => (
                      <option key={type} value={type}>
                        {label}
                      </option>
                    ))}
                  </select>
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="role-event-id">
                    Event (optional)
                  </label>
                  <select id="role-event-id" name="event_id" className="select select-bordered w-full">
                    <option value="">General (all events)</option>
                    {events.map((event) => (
                      <option key={event.id} value={event.id}>
                        {event.name}
                      </option>
                    ))}
                  </select>
                </fieldset>

                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="role-user-id">
                    Volunteer
                  </label>
                  <select id="role-user-id" name="user_id" className="select select-bordered w-full">
                    <option value="">TBD / Open slot</option>
                    {allMembers.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </fieldset>
              </div>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="role-notes">
                  Notes
                </label>
                <input
                  id="role-notes"
                  name="notes"
                  placeholder="Any special instructions..."
                  className="input input-bordered w-full"
                />
              </fieldset>

              <div className="flex gap-2">
                <button type="submit" className="btn btn-primary" disabled={loading}>
                  {loading ? "Assigning..." : "Assign Role"}
                </button>
                <button type="button" className="btn btn-outline" onClick={() => setShowAddForm(false)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Roles by Type */}
      {roles.length === 0 ? (
        <div className="card bg-base-200">
          <div className="card-body text-center text-base-content/60">
            <p>No roles assigned yet.</p>
            <p className="text-sm">Assign volunteers to help run events.</p>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {rolesByType.map(({ type, label, icon: Icon, description, roles: typeRoles }) => (
            <div key={type} className="card border bg-base-100">
              <div className="card-body">
                <div className="flex items-center gap-2">
                  <Icon className="h-5 w-5 text-primary" />
                  <div>
                    <h3 className="font-semibold">{label}s</h3>
                    <p className="text-base-content/60 text-xs">{description}</p>
                  </div>
                  <span className="badge badge-ghost ml-auto">{typeRoles.length}</span>
                </div>

                {typeRoles.length > 0 ? (
                  <ul className="mt-3 space-y-2">
                    {typeRoles.map((role) => (
                      <li key={role.id} className="flex items-center justify-between rounded bg-base-200 p-2 text-sm">
                        <div>
                          <span className="font-medium">
                            {role.user?.name ?? <span className="text-warning">Open slot</span>}
                          </span>
                          {role.event && <span className="ml-2 text-base-content/60">→ {role.event.name}</span>}
                          {!role.event && <span className="ml-2 text-base-content/60">(General)</span>}
                          {role.notes && <p className="mt-1 text-base-content/60 text-xs">{role.notes}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveRole(role.id)}
                          className="btn btn-ghost btn-xs text-error"
                          disabled={loading}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-base-content/60 text-sm">No {label.toLowerCase()}s assigned</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
