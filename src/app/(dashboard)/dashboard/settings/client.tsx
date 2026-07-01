"use client";

import { useCallback, useRef, useState, useTransition } from "react";

export function NameForm({ firstName, lastName }: { firstName: string | null; lastName: string | null }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);

  return (
    <form
      ref={formRef}
      action={(formData) => {
        startTransition(async () => {
          const { updateName } = await import("./actions");
          await updateName(formData);
          setSaved(true);
        });
      }}
      className="space-y-3"
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="form-control w-full max-w-xs">
          <span className="label label-text">First name</span>
          <input
            name="firstName"
            type="text"
            defaultValue={firstName ?? ""}
            maxLength={100}
            className="input input-bordered w-full"
            disabled={pending}
            onChange={() => setSaved(false)}
          />
        </label>
        <label className="form-control w-full max-w-xs">
          <span className="label label-text">Last name</span>
          <input
            name="lastName"
            type="text"
            defaultValue={lastName ?? ""}
            maxLength={100}
            className="input input-bordered w-full"
            disabled={pending}
            onChange={() => setSaved(false)}
          />
        </label>
      </div>
      {saved ? <p className="text-success text-xs">Name saved.</p> : null}
      <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

export function DeleteAccountButton() {
  const [pending, startTransition] = useTransition();

  const handleDelete = useCallback(() => {
    if (
      !window.confirm("Are you sure you want to deactivate your account? This cannot be undone from the dashboard.")
    ) {
      return;
    }
    startTransition(async () => {
      const { deleteAccount } = await import("./actions");
      await deleteAccount();
    });
  }, []);

  return (
    <button type="button" onClick={handleDelete} className="btn btn-error btn-outline btn-sm" disabled={pending}>
      {pending ? "Deactivating…" : "Deactivate account"}
    </button>
  );
}
