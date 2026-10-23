"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import type { Result } from "@/lib/errors/result";
import type { WebhookCandidate } from "@/lib/queries/webhook-match";

import { webhookPayloadSummary } from "./webhook-payload-summary";

type WebhookRow = {
  id: string;
  provider: string;
  event_type: string;
  processing_status: string | null;
  error_message: string | null;
  payload: unknown;
};

interface MatchCandidatesModalActions {
  rankCandidates: (payer: {
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
  }) => Promise<WebhookCandidate[]>;
  matchFailedWebhook: (
    id: string,
    selection: { kind: "candidate"; profileId: string } | { kind: "email"; email: string },
  ) => Promise<Result<void>>;
}

interface MatchCandidatesModalProps {
  row: WebhookRow;
  onClose: () => void;
  actions: MatchCandidatesModalActions;
}

export function MatchCandidatesModal({ row, onClose, actions }: MatchCandidatesModalProps) {
  const summary = webhookPayloadSummary(row.provider, row.payload as never);
  const [candidates, setCandidates] = useState<WebhookCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [overrideEmail, setOverrideEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [first, ...rest] = (summary.payerName ?? "").trim().split(/\s+/);
  const payerInput = {
    firstName: first || null,
    lastName: rest.length > 0 ? rest.join(" ") : null,
    phone: summary.payerPhone,
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: fetch once per row; payerInput derives from row and actions is a stable server action ref
  useEffect(() => {
    let cancelled = false;
    actions
      .rankCandidates(payerInput)
      .then((c) => {
        if (!cancelled) {
          setCandidates(c);
          setLoading(false);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to rank candidates");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [row.id]);

  const amountLabel =
    summary.amount != null
      ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(summary.amount)
      : null;

  const canSubmit =
    !submitting &&
    ((selectedProfileId !== null && overrideEmail === "") ||
      (selectedProfileId === null && overrideEmail.trim().length > 0));

  async function handleSubmit() {
    setSubmitting(true);
    setError(null);
    const selection =
      selectedProfileId !== null
        ? { kind: "candidate" as const, profileId: selectedProfileId }
        : { kind: "email" as const, email: overrideEmail.trim() };
    const result = await actions.matchFailedWebhook(row.id, selection);
    setSubmitting(false);
    if (!result.success) {
      setError((result as { success: false; error?: string }).error ?? "Match failed");
      return;
    }
    onClose();
  }

  return (
    <dialog open className="modal modal-open">
      <div className="modal-box max-w-3xl">
        <h3 className="font-bold text-lg">Match webhook to profile</h3>

        <section className="mt-4 rounded-lg bg-base-200 p-4">
          <h4 className="font-semibold">Payload</h4>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt>Name</dt>
            <dd>{summary.payerName ?? "—"}</dd>
            <dt>Email</dt>
            <dd>{summary.payerEmail ?? "—"}</dd>
            <dt>Phone</dt>
            <dd>{summary.payerPhone ?? "—"}</dd>
            {amountLabel && (
              <>
                <dt>Amount</dt>
                <dd>{amountLabel}</dd>
              </>
            )}
            <dt>Event</dt>
            <dd>{`${row.event_type} · ${row.provider}`}</dd>
            {row.error_message && (
              <>
                <dt>Error</dt>
                <dd className="text-error">{row.error_message}</dd>
              </>
            )}
          </dl>
        </section>

        <section className="mt-4">
          <h4 className="font-semibold">Candidates ({candidates.length} found)</h4>
          {loading ? (
            <p className="text-base-content/60 text-sm">Searching…</p>
          ) : candidates.length === 0 ? (
            <p className="text-base-content/60 text-sm">No candidates found.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {candidates.map((c) => (
                <li key={c.id} className="rounded border border-base-300 p-3">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="radio"
                      name="candidate"
                      className="radio radio-primary mt-1"
                      checked={selectedProfileId === c.id}
                      onChange={() => {
                        setSelectedProfileId(c.id);
                        setOverrideEmail("");
                      }}
                      aria-label={c.name}
                    />
                    <div className="flex-1">
                      <div className="font-medium">{c.name}</div>
                      <div className="text-base-content/60 text-sm">
                        {c.email} · {c.phone ?? "no phone"}
                      </div>
                      <div className="mt-1 flex gap-1 text-xs">
                        {c.signals.name === "exact" && <span className="badge badge-success">✓ name</span>}
                        {c.signals.name === "partial" && <span className="badge badge-warning">~ partial name</span>}
                        {c.signals.phone === "exact" && <span className="badge badge-success">✓ phone</span>}
                      </div>
                    </div>
                    <Link href={`/admin/members/${c.id}`} className="link link-primary text-xs" target="_blank">
                      view profile →
                    </Link>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-4">
          <label htmlFor="override-email" className="text-sm">
            Or enter email directly:
          </label>
          <input
            id="override-email"
            type="email"
            className="input input-bordered input-sm mt-1 w-full"
            value={overrideEmail}
            onChange={(e) => {
              setOverrideEmail(e.target.value);
              if (e.target.value.length > 0) setSelectedProfileId(null);
            }}
            aria-label="enter email directly"
          />
        </section>

        {error && <p className="mt-3 text-error text-sm">{error}</p>}

        <div className="modal-action">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!canSubmit} onClick={handleSubmit}>
            {submitting ? "Matching…" : "Match & Replay"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
