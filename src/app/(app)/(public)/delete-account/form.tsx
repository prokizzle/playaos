"use client";

import { useActionState } from "react";

import { Button } from "@playaos/ui-kit";

import { submitDeleteRequest } from "./actions";

interface FormState {
  success: boolean;
  error?: string;
  submitted: boolean;
}

async function handleSubmit(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await submitDeleteRequest(formData);
  return { ...result, submitted: true };
}

const initialState: FormState = { success: false, submitted: false };

export function DeleteAccountForm() {
  const [state, action, pending] = useActionState(handleSubmit, initialState);

  if (state.submitted && state.success) {
    return (
      <div className="alert alert-success">
        <span>Your deletion request has been submitted. We&apos;ll respond within 30 days.</span>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      {state.error && (
        <div className="alert alert-error">
          <span>{state.error}</span>
        </div>
      )}

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="name">
          Full Name
        </label>
        <input
          id="name"
          name="name"
          type="text"
          required
          className="input input-bordered w-full"
          placeholder="Your full name"
        />
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="email">
          Email Address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          className="input input-bordered w-full"
          placeholder="you@example.com"
        />
        <p className="fieldset-label">The email associated with your account</p>
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="reason">
          Reason (optional)
        </label>
        <textarea
          id="reason"
          name="reason"
          className="textarea textarea-bordered w-full"
          rows={3}
          placeholder="Let us know why you'd like your data deleted"
        />
      </fieldset>

      <Button
        type="submit"
        variant="primary"
        className="w-full"
        loading={pending}
        loadingLabel={<span className="loading loading-spinner loading-sm" />}
      >
        Submit Deletion Request
      </Button>
    </form>
  );
}
