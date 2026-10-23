"use client";

import { useState } from "react";
import { ActionButton } from "@playaos/ui";
import { signupForShift, cancelShiftSignup } from "../../actions";

// Thin wrappers — the kit's ActionButton uses throw-on-error signaling,
// but the existing actions return { ok, reason } without throwing.
async function signupThrow(formData: FormData): Promise<void> {
  const result = await signupForShift({ ok: false, reason: "" }, formData);
  if (!result.ok) throw new Error(result.reason);
}

async function cancelThrow(formData: FormData): Promise<void> {
  const result = await cancelShiftSignup({ ok: false, reason: "" }, formData);
  if (!result.ok) throw new Error(result.reason);
}

export function ShiftSignupButton({
  shiftId,
  mySignup,
}: {
  shiftId: string;
  mySignup: { id: string; status: string | null } | null;
}) {
  const [error, setError] = useState<string | null>(null);

  if (mySignup) {
    return (
      <div>
        <ActionButton
          action={cancelThrow}
          params={{ signupId: mySignup.id }}
          variant="outline"
          size="sm"
          onError={(reason) => setError(reason)}
        >
          {({ pending }) => pending ? "Canceling…" : "Cancel signup"}
        </ActionButton>
        {error && <span className="ml-2 text-xs text-error">{error}</span>}
      </div>
    );
  }

  return (
    <div>
      <ActionButton
        action={signupThrow}
        params={{ shiftId }}
        variant="primary"
        size="sm"
        onError={(reason) => setError(reason)}
      >
        {({ pending }) => pending ? "Signing up…" : "Sign up"}
      </ActionButton>
      {error && <span className="ml-2 text-xs text-error">{error}</span>}
    </div>
  );
}
