"use client";

import { useState } from "react";

import type { AccountDeletionResult } from "./actions";

export interface DeleteAccountActions {
  deleteAccount: (input: { confirmation: string; allCamps: boolean }) => Promise<AccountDeletionResult>;
}
export function DeleteAccountForm({ actions }: { actions: DeleteAccountActions }) {
  const [confirmation, setConfirmation] = useState("");
  const [allCamps, setAllCamps] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AccountDeletionResult | null>(null);

  if (result?.ok)
    return (
      <div role="status" className="alert alert-success">
        {result.warning ?? "Your PlayaOS account has been deleted and you are signed out."}
      </div>
    );
  return (
    <form
      className="space-y-5"
      onSubmit={async (event) => {
        event.preventDefault();
        setLoading(true);
        setResult(null);
        try {
          setResult(await actions.deleteAccount({ confirmation, allCamps }));
        } catch {
          setResult({
            ok: false,
            error: "The request failed. Deletion may be incomplete. Retry here or contact support.",
          });
        } finally {
          setLoading(false);
        }
      }}
    >
      <p>
        This permanently deletes your global PlayaOS sign-in account and removes access to every camp, your personal
        packing, containers, marketplace listings, and personal photos. This cannot be undone.
      </p>
      <p>
        Camps retain anonymized membership records and financial, audit, signed agreement, and operational history.
        Signed agreements, financial records, and operational history can still contain your identifying information.
        This does not delete a camp or other people’s accounts.
      </p>
      <p>
        If you own a camp or are its last active administrator, transfer ownership or appoint another administrator
        first.
      </p>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="checkbox"
          checked={allCamps}
          onChange={(event) => setAllCamps(event.target.checked)}
          disabled={loading}
        />
        <span>
          I understand this deletes my account across all camps and that the records described above are retained.
        </span>
      </label>
      <label className="block" htmlFor="delete-confirmation">
        Type DELETE MY ACCOUNT
      </label>
      <input
        id="delete-confirmation"
        className="input input-bordered w-full"
        value={confirmation}
        onChange={(event) => setConfirmation(event.target.value)}
        disabled={loading}
        autoComplete="off"
      />
      {result && !result.ok && (
        <div role="alert" className="alert alert-error">
          {result.error}
        </div>
      )}
      <button
        type="submit"
        className="btn btn-error w-full"
        disabled={loading || !allCamps || confirmation !== "DELETE MY ACCOUNT"}
      >
        {loading ? "Deleting account…" : "Delete my account permanently"}
      </button>
    </form>
  );
}
