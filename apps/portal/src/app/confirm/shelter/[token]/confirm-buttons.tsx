"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors";

export function ConfirmButtons({
  token,
  decide,
}: {
  token: string;
  decide: (token: string, approved: boolean) => Promise<Result<{ success: true; status: "confirmed" | "declined" }>>;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  async function submit(approved: boolean) {
    setPending(true);
    try {
      const result = await decide(token, approved);
      setMessage(
        result.success
          ? approved
            ? "Request confirmed. The member has been added to your shelter."
            : "Request declined."
          : result.error,
      );
      setDone(result.success);
    } catch {
      setMessage("Unable to save your response. Please try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="space-y-3">
      {message && <p role="status">{message}</p>}
      {!done && (
        <>
          <button type="button" className="btn btn-primary w-full" disabled={pending} onClick={() => void submit(true)}>
            Confirm
          </button>
          <button
            type="button"
            className="btn btn-outline w-full"
            disabled={pending}
            onClick={() => void submit(false)}
          >
            Decline
          </button>
        </>
      )}
    </div>
  );
}
