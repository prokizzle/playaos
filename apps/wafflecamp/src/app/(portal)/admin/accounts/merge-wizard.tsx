"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { X } from "lucide-react";

import type { Result } from "@/lib/errors/result";
import { usePlayaosBackend } from "@/lib/playaos/backend-context";
import { cn } from "@/lib/utils";

import type { AccountProfile, DuplicateGroup } from "./actions";

type Step = 1 | 2 | 3;

export interface MergeWizardActions {
  mergeAccounts: (primaryId: string, duplicateId: string) => Promise<Result<void>>;
}

interface MergeWizardProps {
  group: DuplicateGroup;
  onClose: () => void;
  actions: MergeWizardActions;
}

function roleScore(role: string): number {
  if (role === "admin") return 50;
  if (role === "member") return 25;
  return 0;
}

function recommendPrimary(profiles: [AccountProfile, AccountProfile]): string {
  // Prefer active status, then admin/member role, then most camp years and applications
  const scored = profiles.map((p) => ({
    id: p.id,
    score: (p.status === "active" ? 100 : 0) + roleScore(p.role) + p.campYearCount * 10 + p.applicationCount * 5,
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored[0].id;
}

const STEP_TITLES: Record<Step, string> = {
  1: "Step 1 of 3: Choose Primary Account",
  2: "Step 2 of 3: Review Merge Plan",
  3: "Step 3 of 3: Merge Complete",
};

export function MergeWizard({ group, onClose, actions }: MergeWizardProps) {
  const campOnlyMerge = usePlayaosBackend() === "playaos";
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [primaryId, setPrimaryId] = useState(() => recommendPrimary(group.profiles));
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<{ success: boolean; error?: string } | null>(null);

  // Tuple type guarantees exactly 2 profiles; primaryId is always one of them
  const primary = group.profiles.find((p) => p.id === primaryId) ?? group.profiles[0];
  const duplicate = group.profiles.find((p) => p.id !== primaryId) ?? group.profiles[1];

  const duplicateHasOAuth = !campOnlyMerge && duplicate.provider !== null && duplicate.provider !== "email";

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  function handleClose() {
    dialogRef.current?.close();
    onClose();
    if (result?.success) {
      router.refresh();
    }
  }

  function handleConfirm() {
    startTransition(async () => {
      const res = await actions.mergeAccounts(primaryId, duplicate.id);
      if (!res.success) {
        setResult({ success: false, error: res.error });
      } else {
        setResult({ success: true });
        setStep(3);
      }
    });
  }

  return (
    <dialog ref={dialogRef} className="modal">
      <div className="modal-box max-w-2xl">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-lg">{STEP_TITLES[step]}</h3>
          <button type="button" onClick={handleClose} className="btn btn-ghost btn-sm btn-square">
            <X className="h-4 w-4" />
          </button>
        </div>

        {step === 1 && (
          <div className="mt-4 space-y-4">
            <p className="text-base-content/60 text-sm">
              The primary account keeps its profile data, history, and relationships. Auth identities from the other
              account will be transferred to it.
            </p>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {group.profiles.map((profile) => (
                <label
                  key={profile.id}
                  className={cn(
                    "cursor-pointer space-y-2 rounded-lg border-2 p-4 transition-colors",
                    primaryId === profile.id ? "border-primary bg-primary/5" : "border-base-300",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="primary"
                      className="radio radio-primary radio-sm"
                      checked={primaryId === profile.id}
                      onChange={() => setPrimaryId(profile.id)}
                    />
                    <span className="font-semibold text-sm">{primaryId === profile.id ? "PRIMARY" : "MERGE INTO"}</span>
                  </div>
                  <div className="font-semibold">
                    {profile.firstName} {profile.lastName}
                  </div>
                  <div className="text-base-content/60 text-sm">{profile.email}</div>
                  <div className="text-base-content/50 text-xs">
                    {profile.status}/{profile.role} | {profile.provider ?? "email"} | Camp years:{" "}
                    {profile.campYearCount}
                  </div>
                </label>
              ))}
            </div>

            {primaryId === recommendPrimary(group.profiles) && (
              <div className="text-info text-sm">Recommended: {primary.email}</div>
            )}

            <div className="modal-action">
              <button type="button" className="btn btn-ghost" onClick={handleClose}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setStep(2)}>
                Next
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="mt-4 space-y-4">
            <div className="space-y-2 text-sm">
              <div>
                <strong>Primary (kept):</strong> {primary.email}
              </div>
              <div>
                <strong>Merged (deleted):</strong> {duplicate.email}
              </div>
            </div>

            <div className="space-y-2">
              {duplicateHasOAuth && (
                <div className="flex items-center gap-2 text-sm text-success">
                  <span>&#10003;</span>
                  Transfer {duplicate.provider} identity to primary account
                </div>
              )}
              {duplicateHasOAuth ? (
                <div className="flex items-center gap-2 text-sm text-success">
                  <span>&#10003;</span>
                  {primary.firstName} can sign in with {duplicate.provider} after merge
                </div>
              ) : (
                <div className="flex items-center gap-2 text-base-content/60 text-sm">
                  <span>&#8212;</span>
                  {campOnlyMerge
                    ? "Only this camp's profiles and records are merged. Shared sign-in identities and other camp memberships stay intact."
                    : "No OAuth identity to transfer (duplicate uses email sign-in only)"}
                </div>
              )}
              <div className="flex items-center gap-2 text-sm text-success">
                <span>&#10003;</span>
                {campOnlyMerge ? "Remove duplicate camp profile" : "Delete duplicate profile and auth user"}
              </div>
              {duplicate.applicationCount > 0 && (
                <div className="flex items-center gap-2 text-sm text-success">
                  <span>&#10003;</span>
                  {campOnlyMerge
                    ? `Transfer ${duplicate.applicationCount} camp application(s) to primary profile`
                    : `Delete ${duplicate.applicationCount} draft application(s) from duplicate`}
                </div>
              )}
            </div>

            <div role="alert" className="alert alert-warning">
              <span>This action cannot be undone.</span>
            </div>

            {result?.error && (
              <div role="alert" className="alert alert-error">
                <span>{result.error}</span>
              </div>
            )}

            <div className="modal-action">
              <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>
                Back
              </button>
              <button type="button" className="btn btn-primary" disabled={isPending} onClick={handleConfirm}>
                {isPending ? <span className="loading loading-spinner loading-sm" /> : "Confirm Merge"}
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="mt-4 space-y-4">
            <div role="alert" className="alert alert-success">
              <span>Merge completed successfully</span>
            </div>

            <div className="space-y-2 text-sm">
              {duplicateHasOAuth && (
                <div className="flex items-center gap-2 text-success">
                  <span>&#10003;</span> {duplicate.provider} identity transferred
                </div>
              )}
              <div className="flex items-center gap-2 text-success">
                <span>&#10003;</span> Duplicate profile deleted
              </div>
            </div>

            <div className="text-base-content/60 text-sm">
              <strong>
                {primary.firstName} {primary.lastName}
              </strong>{" "}
              can now sign in with:
              <ul className="mt-1 list-inside list-disc">
                <li>
                  {primary.email} ({primary.provider ?? "email"})
                </li>
                {duplicateHasOAuth && (
                  <li>
                    {duplicate.email} ({duplicate.provider})
                  </li>
                )}
              </ul>
            </div>

            <div className="modal-action">
              <button type="button" className="btn btn-primary" onClick={handleClose}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit" onClick={handleClose}>
          close
        </button>
      </form>
    </dialog>
  );
}
