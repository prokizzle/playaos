"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { UpdateGroupMemberResult } from "./actions";

export interface EditableGroupMember {
  profileId: string;
  name: string;
  phone: string | null;
  dietaryRestrictions: string[] | null;
  hasEpipen: boolean | null;
  tshirtSize: string | null;
  emergencyContactName: string | null;
  emergencyContactRelationship: string | null;
  emergencyContactPhone: string | null;
  arrivalDate: string | null;
  departureDate: string | null;
}

interface EditGroupMemberFormProps {
  member: EditableGroupMember;
  /** The rendered scope (ADR-132); the action re-authorizes it before writing. */
  scopeToken: string;
  /**
   * Whether the member takes part in the rendered scope. A member not registered for the event
   * has no travel dates there, so the date fields are not rendered and never submitted.
   */
  showDates: boolean;
  action: (formData: FormData) => Promise<UpdateGroupMemberResult>;
}

/**
 * Leader edit form for one group member (PLA-971). Renders ONLY the leader-editable fields —
 * identity/auth fields (role, status, email, …) are absent by construction here and rejected
 * server-side by the domain allowlist regardless of what a crafted request sends.
 */
export function EditGroupMemberForm({ member, scopeToken, showDates, action }: EditGroupMemberFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSaved(false);
    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      try {
        const result = await action(formData);
        if (result.success) {
          setSaved(true);
          router.refresh();
        } else {
          setError(result.error ?? "Couldn't save those changes.");
        }
      } catch {
        setError("Couldn't reach the server. Try again.");
      }
    });
  };

  const id = (field: string) => `${member.profileId}-${field}`;

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <input type="hidden" name="target_profile_id" value={member.profileId} />
      <input type="hidden" name="scope_token" value={scopeToken} />

      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {saved && (
        <div role="status" className="alert alert-success text-sm">
          <span>Saved.</span>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor={id("phone")}>
            Phone
          </label>
          <input
            id={id("phone")}
            name="phone"
            type="tel"
            defaultValue={member.phone ?? ""}
            disabled={isPending}
            className="input input-bordered w-full"
          />
        </fieldset>
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor={id("tshirtSize")}>
            T-shirt size
          </label>
          <input
            id={id("tshirtSize")}
            name="tshirtSize"
            type="text"
            defaultValue={member.tshirtSize ?? ""}
            disabled={isPending}
            className="input input-bordered w-full"
          />
        </fieldset>
        {showDates ? (
          <>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={id("arrivalDate")}>
                Arrival date
              </label>
              <input
                id={id("arrivalDate")}
                name="arrivalDate"
                type="date"
                defaultValue={member.arrivalDate ?? ""}
                disabled={isPending}
                className="input input-bordered w-full"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={id("departureDate")}>
                Departure date
              </label>
              <input
                id={id("departureDate")}
                name="departureDate"
                type="date"
                defaultValue={member.departureDate ?? ""}
                disabled={isPending}
                className="input input-bordered w-full"
              />
            </fieldset>
          </>
        ) : null}
      </div>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor={id("dietaryRestrictions")}>
          Dietary restrictions
        </label>
        <input
          id={id("dietaryRestrictions")}
          name="dietaryRestrictions"
          type="text"
          defaultValue={(member.dietaryRestrictions ?? []).join(", ")}
          disabled={isPending}
          className="input input-bordered w-full"
          placeholder="vegetarian, gluten-free"
        />
        <p className="text-base-content/60 text-xs">Comma-separated.</p>
      </fieldset>

      <label className="label cursor-pointer justify-start gap-2">
        <input
          type="checkbox"
          name="hasEpipen"
          value="true"
          defaultChecked={member.hasEpipen ?? false}
          disabled={isPending}
          className="checkbox checkbox-sm"
        />
        <span className="label-text">Carries an EpiPen</span>
      </label>

      <div className="grid gap-3 sm:grid-cols-3">
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor={id("emergencyContactName")}>
            Emergency contact
          </label>
          <input
            id={id("emergencyContactName")}
            name="emergencyContactName"
            type="text"
            defaultValue={member.emergencyContactName ?? ""}
            disabled={isPending}
            className="input input-bordered w-full"
          />
        </fieldset>
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor={id("emergencyContactRelationship")}>
            Relationship
          </label>
          <input
            id={id("emergencyContactRelationship")}
            name="emergencyContactRelationship"
            type="text"
            defaultValue={member.emergencyContactRelationship ?? ""}
            disabled={isPending}
            className="input input-bordered w-full"
          />
        </fieldset>
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor={id("emergencyContactPhone")}>
            Contact phone
          </label>
          <input
            id={id("emergencyContactPhone")}
            name="emergencyContactPhone"
            type="tel"
            defaultValue={member.emergencyContactPhone ?? ""}
            disabled={isPending}
            className="input input-bordered w-full"
          />
        </fieldset>
      </div>

      <div className="flex justify-end">
        <Button type="submit" variant="primary" size="sm" loading={isPending} disabled={isPending}>
          Save changes
        </Button>
      </div>
    </form>
  );
}
