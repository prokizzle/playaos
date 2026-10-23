"use client";

import { useActionState } from "react";
import { updateProfile } from "../../actions";
import type { UpdateProfileState } from "../../form-state";

const INITIAL: UpdateProfileState = { status: "idle" };

export function ProfileEditForm({
  defaults,
}: {
  defaults: {
    bio?: string | null;
    playaName?: string | null;
    phone?: string | null;
    emergencyContactName?: string | null;
    emergencyContactRelationship?: string | null;
    emergencyContactPhone?: string | null;
    profilePhotoPath?: string | null;
    yearJoined?: number | null;
    showSocialsInDirectory?: boolean | null;
  };
}) {
  const [state, action, pending] = useActionState(updateProfile, INITIAL);

  if (state.status === "success") {
    return (
      <div className="alert alert-success text-sm">Profile saved.</div>
    );
  }

  const d = defaults;

  return (
    <form action={action} className="space-y-4">
      <label className="form-control">
        <span className="label-text text-sm font-medium">Playa name</span>
        <input type="text" name="playaName" defaultValue={d.playaName ?? ""}
          className="input input-bordered input-sm w-full max-w-sm" />
      </label>

      <label className="form-control">
        <span className="label-text text-sm font-medium">Bio</span>
        <textarea name="bio" rows={4} maxLength={500} defaultValue={d.bio ?? ""}
          className="textarea textarea-bordered textarea-sm w-full max-w-sm"
          placeholder="A few words about yourself…" />
      </label>

      <label className="form-control">
        <span className="label-text text-sm font-medium">Phone</span>
        <input type="text" name="phone" defaultValue={d.phone ?? ""}
          className="input input-bordered input-sm w-full max-w-sm" />
      </label>

      <fieldset className="max-w-sm space-y-3 rounded-box border border-base-300 p-3">
        <legend className="text-sm font-medium px-1">Emergency contact</legend>
        <label className="form-control">
          <span className="label-text text-xs">Name</span>
          <input type="text" name="emergencyContactName" defaultValue={d.emergencyContactName ?? ""}
            className="input input-bordered input-sm w-full" />
        </label>
        <label className="form-control">
          <span className="label-text text-xs">Relationship</span>
          <input type="text" name="emergencyContactRelationship" defaultValue={d.emergencyContactRelationship ?? ""}
            className="input input-bordered input-sm w-full" />
        </label>
        <label className="form-control">
          <span className="label-text text-xs">Phone</span>
          <input type="text" name="emergencyContactPhone" defaultValue={d.emergencyContactPhone ?? ""}
            className="input input-bordered input-sm w-full" />
        </label>
      </fieldset>

      <label className="form-control">
        <span className="label-text text-sm font-medium">Profile photo path</span>
        <input type="text" name="profilePhotoPath" defaultValue={d.profilePhotoPath ?? ""}
          className="input input-bordered input-sm w-full max-w-sm"
          placeholder="/photos/your-name.jpg" />
      </label>

      <label className="form-control">
        <span className="label-text text-sm font-medium">Year joined</span>
        <input type="number" name="yearJoined" defaultValue={d.yearJoined?.toString() ?? ""}
          className="input input-bordered input-sm w-full max-w-xs"
          min={2020} max={2099} placeholder="2026" />
      </label>

      {/* Checkbox-before-hidden pattern: formData.get() returns the first value
          for duplicate names. When the checkbox is checked it comes first
          ("true" wins). When unchecked the checkbox is absent → hidden's
          "false" is the only (and therefore first) value. */}
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" name="showSocialsInDirectory"
          value="true" defaultChecked={d.showSocialsInDirectory === true}
          className="checkbox checkbox-sm" />
        <span className="label-text">Show social links in the camp directory</span>
      </label>
      <input type="hidden" name="showSocialsInDirectory" value="false" />

      {state.status === "error" && (
        <p className="text-error text-sm">{state.reason}</p>
      )}

      <button type="submit" disabled={pending} className="btn btn-primary btn-sm">
        {pending ? "Saving…" : "Save profile"}
      </button>
    </form>
  );
}
