"use client";

import { useRef, useState } from "react";

import { Button } from "@playaos/ui-kit";
import { useQueryClient } from "@tanstack/react-query";

import { inviteUser } from "./actions";
import { ASSIGNABLE_STATUSES, getRoleLabel, getStatusLabel } from "./member-status";

const ROLES = ["admin", "member"] as const;
const ATTENDING_OPTIONS = [
  { value: "", label: "Not set" },
  { value: "attending", label: "Attending" },
  { value: "not_attending", label: "Not attending" },
  { value: "undecided", label: "Undecided" },
] as const;

export function AddMemberModal() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    setError(null);
    try {
      const result = await inviteUser(formData);
      if (!result.success) {
        setError(result.error);
      } else {
        void queryClient.invalidateQueries({ queryKey: ["admin", "members"] });
        formRef.current?.reset();
        dialogRef.current?.close();
      }
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function openModal() {
    setLoading(false);
    setError(null);
    formRef.current?.reset();
    dialogRef.current?.showModal();
  }

  return (
    <>
      <Button variant="primary" onClick={openModal}>
        Add Member
      </Button>
      <dialog
        ref={dialogRef}
        aria-labelledby="add-member-title"
        className="modal"
        onCancel={(e) => {
          if (loading) e.preventDefault();
        }}
      >
        <div className="modal-box max-w-2xl">
          <h3 id="add-member-title" className="mb-4 font-bold text-lg">
            Add Member
          </h3>
          <form ref={formRef} action={handleSubmit} className="grid grid-cols-2 gap-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="first_name">
                First Name
              </label>
              <input
                id="first_name"
                name="first_name"
                type="text"
                required
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="last_name">
                Last Name
              </label>
              <input
                id="last_name"
                name="last_name"
                type="text"
                required
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset col-span-2">
              <label className="fieldset-legend" htmlFor="modal-email">
                Email
              </label>
              <input
                id="modal-email"
                name="email"
                type="email"
                required
                className="input input-bordered w-full bg-base-200"
              />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="phone">
                Phone
              </label>
              <input id="phone" name="phone" type="tel" className="input input-bordered w-full bg-base-200" />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="invite-role">
                Role
              </label>
              <select
                id="invite-role"
                name="role"
                defaultValue="member"
                className="select select-bordered w-full bg-base-200"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {getRoleLabel(r)}
                  </option>
                ))}
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="invite-status">
                Status
              </label>
              <select
                id="invite-status"
                name="status"
                defaultValue="active"
                className="select select-bordered w-full bg-base-200"
              >
                {ASSIGNABLE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {getStatusLabel(s)}
                  </option>
                ))}
              </select>
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="invite-attending">
                Attending
              </label>
              <select
                id="invite-attending"
                name="attending"
                defaultValue=""
                className="select select-bordered w-full bg-base-200"
              >
                {ATTENDING_OPTIONS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </fieldset>
            <div className="col-span-2 flex flex-wrap gap-4">
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" name="virgin_burner" className="checkbox checkbox-sm" />
                <span className="label-text">Virgin Burner</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input type="checkbox" name="send_invite" defaultChecked className="checkbox checkbox-sm" />
                <span className="label-text">Send invite email</span>
              </label>
            </div>
            {error && <p className="col-span-2 text-error text-sm">{error}</p>}
            <div className="modal-action col-span-2">
              <Button variant="ghost" type="button" disabled={loading} onClick={() => dialogRef.current?.close()}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" loading={loading}>
                {loading ? "Adding..." : "Add Member"}
              </Button>
            </div>
          </form>
        </div>
        {!loading && (
          <form method="dialog" className="modal-backdrop">
            <button type="submit">close</button>
          </form>
        )}
      </dialog>
    </>
  );
}
