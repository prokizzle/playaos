"use client";

import { useId, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";

import type { DuplicateProfile } from "./detect-duplicates";
import type { MergeResult } from "./merge-accounts";

interface MergeWizardActions {
  mergeAccounts: (primaryProfileId: string, duplicateProfileId: string) => Promise<MergeResult>;
}

interface MergeWizardProps {
  profiles: DuplicateProfile[];
  actions: MergeWizardActions;
}

type Step = "select" | "review" | "result";

/** Score a profile for auto-recommendation as the merge primary. Higher = better candidate. */
function scoreProfile(profile: DuplicateProfile): number {
  let score = 0;
  if (profile.status === "active") score += 100;
  if (profile.role === "admin" || profile.role === "super_admin") score += 50;
  if (profile.role === "member") score += 25;
  score += profile.campYears.length * 10;
  score += profile.applicationCount * 5;
  return score;
}

export function MergeWizard({ profiles, actions }: MergeWizardProps) {
  const instanceId = useId();
  const titleId = `${instanceId}-title`;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();

  const scores = profiles.map((p) => ({ profile: p, score: scoreProfile(p) }));
  const recommended =
    scores.length > 0 ? scores.reduce((best, curr) => (curr.score >= best.score ? curr : best), scores[0]) : null;

  const [step, setStep] = useState<Step>("select");
  const [primaryId, setPrimaryId] = useState<string>(recommended?.profile.id ?? "");
  const [merging, setMerging] = useState(false);
  const [result, setResult] = useState<MergeResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (profiles.length < 2 || !recommended) return null;

  const primaryProfile = profiles.find((p) => p.id === primaryId);
  const duplicateProfile = profiles.find((p) => p.id !== primaryId);
  if (!primaryProfile || !duplicateProfile) return null;

  function open() {
    setStep("select");
    setPrimaryId(recommended?.profile.id ?? "");
    setResult(null);
    setError(null);
    dialogRef.current?.showModal();
  }

  function close() {
    if (merging) return;
    dialogRef.current?.close();
    triggerRef.current?.focus();
    if (result) router.refresh();
  }

  async function handleMerge() {
    if (!primaryProfile || !duplicateProfile) return;
    setMerging(true);
    setError(null);
    try {
      const res = await actions.mergeAccounts(primaryProfile.id, duplicateProfile.id);
      setResult(res);
      setStep("result");
    } catch (err) {
      logError(err, { action: "mergeWizard.mergeAccounts" });
      setError("Merge failed. Please try again.");
    } finally {
      setMerging(false);
    }
  }

  return (
    <>
      <Button variant="primary" size="sm" ref={triggerRef} onClick={open}>
        Merge
      </Button>

      <dialog
        ref={dialogRef}
        className="modal"
        aria-modal="true"
        aria-labelledby={titleId}
        onCancel={(event) => {
          if (merging) {
            event.preventDefault();
            return;
          }
          close();
        }}
      >
        <div className="modal-box max-w-2xl">
          {/* Step indicator */}
          <ul className="steps steps-horizontal mb-6 w-full">
            <li className="step step-primary">Select primary</li>
            <li className={`step ${step === "review" || step === "result" ? "step-primary" : ""}`}>Review</li>
            <li className={`step ${step === "result" ? "step-primary" : ""}`}>Done</li>
          </ul>

          {step === "select" && (
            <SelectStep
              profiles={profiles}
              scores={Object.fromEntries(scores.map((s) => [s.profile.id, s.score]))}
              primaryId={primaryId}
              recommendedId={recommended.profile.id}
              titleId={titleId}
              onSelect={setPrimaryId}
              onNext={() => setStep("review")}
              onCancel={close}
            />
          )}

          {step === "review" && (
            <ReviewStep
              primary={primaryProfile}
              duplicate={duplicateProfile}
              titleId={titleId}
              merging={merging}
              error={error}
              onBack={() => setStep("select")}
              onConfirm={handleMerge}
            />
          )}

          {step === "result" && result && (
            <ResultStep result={result} primary={primaryProfile} titleId={titleId} onClose={close} />
          )}
        </div>
        <form method="dialog" className="modal-backdrop">
          <button
            type="submit"
            disabled={merging}
            onClick={(event) => {
              if (merging) {
                event.preventDefault();
                return;
              }
              close();
            }}
          >
            close
          </button>
        </form>
      </dialog>
    </>
  );
}

interface SelectStepProps {
  profiles: DuplicateProfile[];
  scores: Record<string, number>;
  primaryId: string;
  recommendedId: string;
  titleId: string;
  onSelect: (id: string) => void;
  onNext: () => void;
  onCancel: () => void;
}

function SelectStep({
  profiles,
  scores,
  primaryId,
  recommendedId,
  titleId,
  onSelect,
  onNext,
  onCancel,
}: SelectStepProps) {
  return (
    <>
      <h3 id={titleId} className="mb-1 font-bold text-lg">
        Select primary account
      </h3>
      <p className="mb-4 text-base-content/60 text-sm">
        The primary account will be kept. If only the duplicate has an auth account, that auth account will be linked to
        the primary profile.
      </p>

      <div className="space-y-3">
        {profiles.map((profile) => (
          <label
            key={profile.id}
            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
              primaryId === profile.id ? "border-primary bg-primary/5" : "hover:bg-base-200"
            }`}
          >
            <input
              type="radio"
              className="radio radio-primary mt-0.5"
              checked={primaryId === profile.id}
              onChange={() => onSelect(profile.id)}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-medium">
                  {profile.firstName} {profile.lastName}
                </span>
                {profile.id === recommendedId && <span className="badge badge-primary badge-sm">Recommended</span>}
              </div>
              <div className="mt-1 text-base-content/60 text-xs">
                {profile.email} · {profile.status ?? "unknown"} · {profile.role ?? "no role"} ·{" "}
                {profile.supabaseUserId ? "Has auth account" : "No auth account"} · Score: {scores[profile.id]}
              </div>
            </div>
          </label>
        ))}
      </div>

      <div className="modal-action">
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" size="sm" onClick={onNext}>
          Next →
        </Button>
      </div>
    </>
  );
}

interface ReviewStepProps {
  primary: DuplicateProfile;
  duplicate: DuplicateProfile;
  titleId: string;
  merging: boolean;
  error: string | null;
  onBack: () => void;
  onConfirm: () => void;
}

function ReviewStep({ primary, duplicate, titleId, merging, error, onBack, onConfirm }: ReviewStepProps) {
  return (
    <>
      <h3 id={titleId} className="mb-1 font-bold text-lg">
        Review merge plan
      </h3>
      <p className="mb-4 text-base-content/60 text-sm">This action cannot be undone.</p>

      <div className="space-y-3 text-sm">
        <div className="rounded-md bg-base-200 p-3">
          <div className="font-medium text-base-content/50 text-xs uppercase tracking-wide">Keeping (primary)</div>
          <div className="mt-1 font-medium">
            {primary.firstName} {primary.lastName}
          </div>
          <div className="text-base-content/60">{primary.email ?? "No email on file"}</div>
        </div>

        <div className="rounded-md bg-base-200 p-3">
          <div className="font-medium text-base-content/50 text-xs uppercase tracking-wide">Merging into primary</div>
          <div className="mt-1 font-medium">
            {duplicate.firstName} {duplicate.lastName}
          </div>
          <div className="text-base-content/60">{duplicate.email ?? "No email on file"}</div>
        </div>

        <div className="rounded-md border border-warning/30 bg-warning/10 p-3">
          <div className="font-medium text-warning-content text-xs">What will happen:</div>
          <ul className="mt-1 list-inside list-disc space-y-0.5 text-base-content/70 text-xs">
            {duplicate.supabaseUserId && !primary.supabaseUserId && (
              <li>
                The auth account for {duplicate.email ?? "the duplicate profile"} will be linked to the primary profile
              </li>
            )}
            {duplicate.supabaseUserId && primary.supabaseUserId && (
              <li>
                The duplicate auth account will be deleted ({primary.email ?? "the primary account"} keeps its own auth
                account)
              </li>
            )}
            <li>The duplicate account and its data will be permanently deleted</li>
            <li>This merge will be logged for audit purposes</li>
          </ul>
        </div>
      </div>

      {error && <div className="alert alert-error mt-4 text-sm">{error}</div>}

      <div className="modal-action">
        <Button variant="ghost" size="sm" loading={merging} onClick={onBack}>
          ← Back
        </Button>
        <Button variant="error" size="sm" loading={merging} onClick={onConfirm}>
          {merging ? <span className="loading loading-spinner loading-xs" /> : null}
          Confirm merge
        </Button>
      </div>
    </>
  );
}

interface ResultStepProps {
  result: MergeResult;
  primary: DuplicateProfile;
  titleId: string;
  onClose: () => void;
}

function ResultStep({ result, primary, titleId, onClose }: ResultStepProps) {
  return (
    <>
      <h3 id={titleId} className="mb-1 font-bold text-lg">
        Merge complete
      </h3>

      <div className="space-y-3 text-sm">
        <div className="rounded-md bg-success/10 p-3">
          <div className="font-medium text-success">Accounts merged successfully</div>
          <div className="mt-1 text-base-content/60">
            {/* Either address may be absent (ADR-060). React renders `null` as nothing,
                so without a fallback this reads " was merged into ." — a blank the type
                system cannot flag, since null is a legal ReactNode. */}
            {result.mergedProfileEmail ?? "An account with no email"} was merged into{" "}
            {primary.email ?? "an account with no email"}.
          </div>
        </div>

        {result.authTransferred && (
          <p className="text-base-content/70 text-xs">Auth account linked to primary profile.</p>
        )}
      </div>

      <div className="modal-action">
        <Button variant="primary" size="sm" onClick={onClose}>
          Done
        </Button>
      </div>
    </>
  );
}
