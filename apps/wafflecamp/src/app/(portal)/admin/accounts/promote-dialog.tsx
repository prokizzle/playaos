"use client";

import { useEffect, useRef, useTransition } from "react";

import { useRouter } from "next/navigation";

import { X } from "lucide-react";

import type { Result } from "@/lib/errors/result";

import type { NeedsAttentionProfile } from "./actions";

function roleChangeLabel(role: string): string {
  if (role === "applicant") return 'Set role to "member"';
  return `Keep role "${role}"`;
}

export interface PromoteDialogActions {
  promoteToActive: (profileIds: string[]) => Promise<Result<void>>;
}

interface PromoteDialogProps {
  profiles: NeedsAttentionProfile[];
  onClose: () => void;
  actions: PromoteDialogActions;
}

export function PromoteDialog({ profiles, onClose, actions }: PromoteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  function handleClose() {
    dialogRef.current?.close();
    onClose();
  }

  function handlePromote() {
    startTransition(async () => {
      const result = await actions.promoteToActive(profiles.map((p) => p.id));
      if (!result.success) {
        alert(`Error: ${result.error}`);
        return;
      }
      handleClose();
      router.refresh();
    });
  }

  const isBulk = profiles.length > 1;

  return (
    <dialog ref={dialogRef} className="modal">
      <div className="modal-box">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-lg">
            {isBulk ? `Promote ${profiles.length} Profiles to Active` : "Promote to Active Member"}
          </h3>
          <button type="button" onClick={handleClose} className="btn btn-ghost btn-sm btn-square">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {profiles.map((p) => (
            <div key={p.id} className="text-sm">
              <strong>
                {p.firstName} {p.lastName}
              </strong>{" "}
              ({p.email})
              <span className="ml-2 text-base-content/50">
                {p.role === "applicant" ? "applicant -> member" : `stays ${p.role}`}
              </span>
            </div>
          ))}

          <div className="mt-4 space-y-1 text-sm">
            <div className="flex items-center gap-2 text-success">
              <span>&#10003;</span> Set status to &quot;active&quot;
            </div>
            <div className="flex items-center gap-2 text-success">
              <span>&#10003;</span>{" "}
              {isBulk ? "Set role to member (unless already member/admin)" : roleChangeLabel(profiles[0].role)}
            </div>
            <div className="flex items-center gap-2 text-success">
              <span>&#10003;</span> Create camp year record ({new Date().getFullYear()})
            </div>
          </div>
        </div>

        <div className="modal-action">
          <button type="button" className="btn btn-ghost" onClick={handleClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={isPending} onClick={handlePromote}>
            {isPending ? <span className="loading loading-spinner loading-sm" /> : isBulk ? "Promote All" : "Promote"}
          </button>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit" onClick={handleClose}>
          close
        </button>
      </form>
    </dialog>
  );
}
