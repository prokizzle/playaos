"use client";

import { useActionState } from "react";

import { Button, Field, Input, Textarea } from "@playaos/ui-kit";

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

      <Field htmlFor="name" label="Full Name">
        <Input id="name" name="name" type="text" required placeholder="Your full name" />
      </Field>

      <Field htmlFor="email" label="Email Address" helper="The email associated with your account">
        <Input id="email" name="email" type="email" required placeholder="you@example.com" />
      </Field>

      <Field htmlFor="reason" label="Reason (optional)">
        <Textarea id="reason" name="reason" rows={3} placeholder="Let us know why you'd like your data deleted" />
      </Field>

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
