"use client";

import { useActionState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";

interface VendorDeleteFormProps {
  vendorId: string;
  /** The rendered event scope token (ADR-132); the action re-authorizes it. */
  scope: string;
  deleteAction: (formData: FormData) => Promise<Result<void>>;
}

/**
 * Delete button for a shared roster vendor. The action refuses with a conflict when the vendor
 * still has quotes, payments or budget items outside the rendered scope; show that message
 * instead of letting the submit fail silently.
 */
export function VendorDeleteForm({ vendorId, scope, deleteAction }: VendorDeleteFormProps) {
  const [error, submit, isPending] = useActionState<string | null, FormData>(async (_previous, formData) => {
    const result = await deleteAction(formData);
    return result.success ? null : result.error;
  }, null);

  return (
    <form action={submit}>
      <input type="hidden" name="vendorId" value={vendorId} />
      <input type="hidden" name="scope" value={scope} />
      <Button variant="ghost" size="sm" className="text-error" type="submit" disabled={isPending}>
        Delete
      </Button>
      {error && (
        <p role="alert" className="mt-1 max-w-xs text-error text-sm">
          {error}
        </p>
      )}
    </form>
  );
}
