"use client";

import { useActionState } from "react";

import type { SupportRequestResult } from "./actions";
import { SUPPORT_TOPICS } from "./constants";

export interface SupportFormActions {
  submitSupportRequest: (formData: FormData) => Promise<SupportRequestResult>;
}

interface SupportFormProps {
  actions: SupportFormActions;
}

interface SupportFormState {
  status: "idle" | "success" | "error";
  message?: string;
}

const initialState: SupportFormState = { status: "idle" };

function toFormState(result: SupportRequestResult): SupportFormState {
  if (result.success) {
    return {
      status: "success",
      message: "Your support request was sent. We'll reply by email within 1-2 business days.",
    };
  }

  return {
    status: "error",
    message: result.error || "We couldn't send your request. Email info@wafflecamp.com directly.",
  };
}

export function SupportForm({ actions }: SupportFormProps) {
  async function handleSubmit(_prev: SupportFormState, formData: FormData): Promise<SupportFormState> {
    return toFormState(await actions.submitSupportRequest(formData));
  }

  const [state, action, pending] = useActionState(handleSubmit, initialState);

  if (state.status === "success") {
    return (
      <div role="alert" className="alert alert-success">
        <span>{state.message}</span>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      {state.status === "error" && state.message && (
        <div role="alert" className="alert alert-error">
          <span>{state.message}</span>
        </div>
      )}

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="name">
          Name
        </label>
        <input id="name" name="name" type="text" required className="input input-bordered w-full" autoComplete="name" />
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="email">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          className="input input-bordered w-full"
          autoComplete="email"
        />
      </fieldset>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="topic">
          Topic
        </label>
        <select id="topic" name="topic" required className="select select-bordered w-full" defaultValue="">
          <option value="" disabled>
            Select a topic
          </option>
          {SUPPORT_TOPICS.map((topic) => (
            <option key={topic}>{topic}</option>
          ))}
        </select>
      </fieldset>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="device">
            Device
          </label>
          <input
            id="device"
            name="device"
            type="text"
            className="input input-bordered w-full"
            placeholder="iPhone 15, Safari, etc."
          />
        </fieldset>

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="appVersion">
            App Version
          </label>
          <input id="appVersion" name="appVersion" type="text" className="input input-bordered w-full" />
        </fieldset>
      </div>

      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="message">
          Message
        </label>
        <textarea id="message" name="message" required className="textarea textarea-bordered w-full" rows={6} />
      </fieldset>

      <div className="hidden" aria-hidden="true">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <button type="submit" disabled={pending} className="btn btn-primary w-full gap-2">
        {pending ? (
          <>
            <span className="loading loading-spinner loading-sm" aria-hidden="true" />
            <span>Sending...</span>
          </>
        ) : (
          "Send Support Request"
        )}
      </button>
    </form>
  );
}
