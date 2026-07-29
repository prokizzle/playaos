"use client";

import { useState, useTransition } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button, Card, Field, Input, Select } from "@playaos/ui-kit";

export interface GroupMemberRow {
  profileId: string;
  role: string;
  status: string;
  label: string | null;
  email: string | null;
}

export interface GroupRow {
  id: string;
  name: string | null;
  leaderProfileId: string | null;
  leaderName: string | null;
  memberCount: number;
  members: GroupMemberRow[];
}

export interface EligibleLeader {
  id: string;
  label: string | null;
  email: string | null;
}

/** Actions are injected so this component can be unit tested without mocking the
 *  server-action module (see the Component-Action pattern). */
export interface MemberGroupsActions {
  createGroup: (formData: FormData) => Promise<Result<{ id: string }>>;
  renameGroup: (formData: FormData) => Promise<Result<void>>;
  transferLeadership: (formData: FormData) => Promise<Result<void>>;
}

interface Props {
  groups: GroupRow[];
  eligibleLeaders: EligibleLeader[];
  actions: MemberGroupsActions;
}

export function MemberGroupsManager({ groups, eligibleLeaders, actions }: Props) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  /** Server actions return Result<T>; surface the failure instead of throwing so
   *  the admin sees why (e.g. "already in another group") rather than a blank form. */
  const run = (fn: () => Promise<Result<unknown>>, onDone?: () => void) => {
    setError(null);
    startTransition(async () => {
      const result = await fn();
      if (!result.success) {
        setError(result.error);
        return;
      }
      onDone?.();
    });
  };

  return (
    <div className="space-y-6">
      {error ? (
        <div role="alert" className="alert alert-error">
          <span>{error}</span>
        </div>
      ) : null}

      <Card title="Create a group">
        {eligibleLeaders.length === 0 ? (
          <p className="text-base-content/60 text-sm">
            Every member is already in a group. Remove someone from their group to make them available to lead a new
            one.
          </p>
        ) : (
          <form
            action={(formData) => {
              run(
                () => actions.createGroup(formData),
                () => {
                  (document.getElementById("create-group-form") as HTMLFormElement | null)?.reset();
                },
              );
            }}
            id="create-group-form"
            className="flex flex-wrap items-end gap-3"
          >
            <Field htmlFor="name" label="Group name">
              <Input id="name" name="name" required disabled={isPending} placeholder="The Nomads" />
            </Field>
            <Field htmlFor="leader_profile_id" label="Leader">
              <Select id="leader_profile_id" name="leader_profile_id" required disabled={isPending}>
                <option value="">Select a member…</option>
                {eligibleLeaders.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                    {m.email ? ` (${m.email})` : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Creating…" : "Create group"}
            </Button>
          </form>
        )}
      </Card>

      <Card title={`Groups (${groups.length})`}>
        {groups.length === 0 ? (
          <p className="text-base-content/60 text-sm">No groups yet — create the first one above.</p>
        ) : (
          <ul className="divide-y divide-base-300">
            {groups.map((g) => {
              const transferable = g.members.filter((m) => m.status === "active" && m.role !== "leader");
              return (
                <li key={g.id} className="space-y-3 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{g.name ?? "Unnamed group"}</p>
                      <p className="text-base-content/60 text-sm">
                        {g.leaderName ? `Led by ${g.leaderName}` : "No leader — assign one below"} · {g.memberCount}{" "}
                        {g.memberCount === 1 ? "member" : "members"}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={isPending}
                      onClick={() => setRenaming(renaming === g.id ? null : g.id)}
                    >
                      Rename
                    </Button>
                  </div>

                  {renaming === g.id ? (
                    <form
                      action={(formData) => {
                        run(
                          () => actions.renameGroup(formData),
                          () => setRenaming(null),
                        );
                      }}
                      className="flex flex-wrap items-end gap-3"
                    >
                      <input type="hidden" name="group_id" value={g.id} />
                      <Field htmlFor={`rename-${g.id}`} label="New name">
                        <Input
                          id={`rename-${g.id}`}
                          name="name"
                          required
                          defaultValue={g.name ?? ""}
                          disabled={isPending}
                        />
                      </Field>
                      <Button type="submit" disabled={isPending}>
                        Save
                      </Button>
                    </form>
                  ) : null}

                  {transferable.length > 0 ? (
                    <form
                      action={(formData) => {
                        run(() => actions.transferLeadership(formData));
                      }}
                      className="flex flex-wrap items-end gap-3"
                    >
                      <input type="hidden" name="group_id" value={g.id} />
                      <Field htmlFor={`transfer-${g.id}`} label="Transfer leadership to">
                        <Select id={`transfer-${g.id}`} name="new_leader_profile_id" required disabled={isPending}>
                          <option value="">Select a member…</option>
                          {transferable.map((m) => (
                            <option key={m.profileId} value={m.profileId}>
                              {m.label}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Button type="submit" variant="ghost" disabled={isPending}>
                        Transfer
                      </Button>
                    </form>
                  ) : null}

                  {g.members.length > 0 ? (
                    <ul className="text-base-content/70 text-sm">
                      {g.members.map((m) => (
                        <li key={m.profileId}>
                          {m.label} — {m.role === "leader" ? "Leader" : "Member"}
                          {m.status !== "active" ? ` (${m.status})` : ""}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
