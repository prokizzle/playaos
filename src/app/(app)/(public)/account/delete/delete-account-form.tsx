"use client";

import { useActionState, useEffect } from "react";

import { LOGIN_PATH } from "@playa-os/portal-data/contracts/login-redirect";
import { createBrowserSupabaseClient } from "@playa-os/portal-infra/supabase/browser";
import { Button } from "@playaos/ui-kit";

import { deleteAccountAction } from "./actions";

type State = { success?: boolean; error?: string };

async function submit(_prev: State, _formData: FormData): Promise<State> {
  const result = await deleteAccountAction();
  return { success: result.success, error: result.success ? undefined : result.error };
}

const initialState: State = {};

export function DeleteAccountForm() {
  const [state, action, isPending] = useActionState(submit, initialState);

  if (state.success) {
    return (
      <div className="flex flex-col gap-4">
        <div className="alert alert-success">
          <span>Your account has been deleted. Signing you out…</span>
        </div>
        <SignOutAndRedirect />
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-6">
      {state.error && (
        <div className="alert alert-error">
          <span>{state.error}</span>
        </div>
      )}

      <p className="text-base-content/80">
        This will permanently delete your account and all associated data. You will be signed out and will need to sign
        in again to use the app with a new account.
      </p>

      <div className="flex gap-3">
        <Button
          type="submit"
          variant="error"
          loading={isPending}
          loadingLabel={<span className="loading loading-spinner loading-sm" />}
        >
          Delete my account
        </Button>
      </div>
    </form>
  );
}

function SignOutAndRedirect() {
  useEffect(() => {
    try {
      const supabase = createBrowserSupabaseClient();
      supabase.auth.signOut().finally(() => {
        window.location.href = LOGIN_PATH;
      });
    } catch {
      window.location.href = LOGIN_PATH;
    }
  }, []);

  return (
    <div className="flex items-center gap-2 text-base-content/60">
      <span className="loading loading-spinner loading-sm" />
      <span>Redirecting to sign in…</span>
    </div>
  );
}
