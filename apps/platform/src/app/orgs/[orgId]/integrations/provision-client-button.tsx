"use client";

import { useActionState, useEffect } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { ProvisionState } from "./actions";

interface ProvisionClientButtonProps {
  action: (prev: ProvisionState, fd: FormData) => Promise<ProvisionState>;
}

export function ProvisionClientButton({ action }: ProvisionClientButtonProps) {
  const router = useRouter();
  const [state, formAction, isPending] = useActionState<ProvisionState, FormData>(action, { ok: false, error: "" });

  useEffect(() => {
    if (state.ok) {
      router.refresh();
    }
  }, [state.ok, router]);

  return (
    <form action={formAction} className="flex flex-col items-start gap-2 sm:items-end">
      <Button type="submit" size="sm" disabled={isPending}>
        {isPending ? "Provisioning…" : "Provision client"}
      </Button>
      {!state.ok && state.error ? (
        <div className="alert alert-error alert-sm" role="alert">
          {state.error}
        </div>
      ) : null}
      {state.ok ? (
        <div className="alert alert-success alert-sm" role="status">
          Client provisioned.
        </div>
      ) : null}
    </form>
  );
}
