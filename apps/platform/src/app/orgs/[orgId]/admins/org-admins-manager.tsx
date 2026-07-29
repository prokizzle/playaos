"use client";

import { useState } from "react";

import { Badge, Button, Card, Field, Input, PageHeader, Select } from "@playaos/ui-kit";

import type { ActionResult } from "./actions";
import type { OrgAdminRow } from "./data";

export interface OrgAdminsActions {
  invite: (
    orgId: string,
    input: { email: string; firstName: string; lastName: string; role: "admin" | "super_admin" },
  ) => Promise<ActionResult>;
  changeRole: (orgId: string, profileId: string, role: "admin" | "super_admin" | "member") => Promise<ActionResult>;
  remove: (orgId: string, profileId: string) => Promise<ActionResult>;
}

interface OrgAdminsManagerProps {
  orgId: string;
  admins: OrgAdminRow[];
  pendingInvites: OrgAdminRow[];
  actions: OrgAdminsActions;
}

export function OrgAdminsManager({ orgId, admins, pendingInvites, actions }: OrgAdminsManagerProps) {
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [role, setRole] = useState<"admin" | "super_admin">("admin");
  const [busy, setBusy] = useState(false);

  // Mirror the server guard (data.ts assertNotLastSuperAdmin): a super_admin is the "last"
  // one only when no OTHER active/approved super_admin remains. A pending invite_sent
  // super_admin does not count as coverage, so its own row stays actionable.
  const activeSuperAdmins = admins.filter(
    (a) => a.role === "super_admin" && (a.status === "active" || a.status === "approved"),
  );
  const isLastSuperAdmin = (a: OrgAdminRow) =>
    a.role === "super_admin" && activeSuperAdmins.filter((s) => s.id !== a.id).length === 0;

  async function run(fn: () => Promise<ActionResult>) {
    setError(null);
    setBusy(true);
    try {
      const result = await fn();
      if (!result.success) setError(result.error);
      return result;
    } catch (err) {
      // Catch here (not just finally): several callers fire run() without awaiting (row
      // onChange), so a rejected action would become an unhandled rejection with no error
      // shown. Surface it inline and return a failure result instead.
      const message = err instanceof Error ? err.message : "Something went wrong";
      setError(message);
      return { success: false, error: message };
    } finally {
      // Always clear busy, even if the action promise rejects — otherwise the whole
      // table locks up permanently on an unexpected failure.
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Admins" subtitle="Manage who can administer this organization." className="mb-2" />

      {error ? (
        <div className="alert alert-error text-sm" role="alert">
          {error}
        </div>
      ) : null}

      <Card title="Admins" className="shadow-sm">
        <div className="overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {admins.map((admin) => (
                <tr key={admin.id}>
                  <td>{admin.name ?? "—"}</td>
                  <td className="font-mono text-xs">{admin.email ?? "No email on file"}</td>
                  <td>
                    <Select
                      aria-label={`Role for ${admin.email ?? "admin with no email"}`}
                      value={admin.role ?? "admin"}
                      disabled={busy || isLastSuperAdmin(admin)}
                      onChange={(e) =>
                        run(() => actions.changeRole(orgId, admin.id, e.target.value as "admin" | "super_admin"))
                      }
                    >
                      <option value="admin">Admin</option>
                      <option value="super_admin">Super admin</option>
                    </Select>
                  </td>
                  <td>
                    <Badge tone={admin.status === "active" ? "success" : "ghost"} size="sm">
                      {admin.status ?? "—"}
                    </Badge>
                  </td>
                  <td className="flex gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || isLastSuperAdmin(admin)}
                      onClick={() => run(() => actions.changeRole(orgId, admin.id, "member"))}
                    >
                      Demote
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || isLastSuperAdmin(admin)}
                      onClick={() => run(() => actions.remove(orgId, admin.id))}
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {pendingInvites.length > 0 ? (
        <Card title="Pending invites" className="shadow-sm">
          <ul className="space-y-1 text-sm">
            {pendingInvites.map((invite) => (
              <li key={invite.id} className="font-mono text-xs">
                {invite.email ?? "No email on file"}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card title="Invite admin" className="shadow-sm">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const result = await run(() => actions.invite(orgId, { email, firstName, lastName, role }));
            if (result.success) {
              setEmail("");
              setFirstName("");
              setLastName("");
              setRole("admin");
            }
          }}
        >
          <Field htmlFor="invite-email" label="Email">
            <Input id="invite-email" type="email" value={email} required onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field htmlFor="invite-first" label="First name">
            <Input id="invite-first" value={firstName} required onChange={(e) => setFirstName(e.target.value)} />
          </Field>
          <Field htmlFor="invite-last" label="Last name">
            <Input id="invite-last" value={lastName} required onChange={(e) => setLastName(e.target.value)} />
          </Field>
          <Field htmlFor="invite-role" label="Role">
            <Select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as "admin" | "super_admin")}>
              <option value="admin">Admin</option>
              <option value="super_admin">Super admin</option>
            </Select>
          </Field>
          <Button type="submit" size="sm" disabled={busy}>
            Send invite
          </Button>
        </form>
      </Card>
    </div>
  );
}
