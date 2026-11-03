"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import type { MemberEventRequirement } from "@playa-os/portal-data/members/event-readiness";
import { Button } from "@playaos/ui-kit";

interface EventRequirementsGateProps {
  requirements: MemberEventRequirement[];
  actions: { completeRequirement: (id: string, version: number) => Promise<{ success: boolean; error?: string }> };
  logoSrc?: string;
}

export function EventRequirementsGate({ requirements, actions }: EventRequirementsGateProps) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const incomplete = requirements.filter((requirement) => !requirement.completed);

  async function complete(requirement: MemberEventRequirement) {
    setPendingId(requirement.id);
    setError(null);
    try {
      const result = await actions.completeRequirement(requirement.id, requirement.templateVersion);
      if (!result.success) {
        setError(result.error ?? "Could not save your response. Please try again.");
      } else {
        router.refresh();
      }
    } catch {
      setError("Could not save your response. Please try again.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section className="mx-auto w-full max-w-lg space-y-5 rounded-xl border border-base-300 bg-base-100 p-6">
      <div>
        <h1 className="font-bold text-2xl">Event requirements</h1>
        <p className="mt-2 text-base-content/60">Complete these items to continue.</p>
      </div>
      <ul className="space-y-4">
        {incomplete.map((requirement) => (
          <li key={requirement.id} className="rounded-lg border border-base-300 p-4">
            <h2 className="font-semibold">{requirement.title}</h2>
            {requirement.description && <p className="mt-1 text-base-content/70 text-sm">{requirement.description}</p>}
            {requirement.completionMode === "admin_confirm" ? (
              <p className="mt-3 text-base-content/60 text-sm">An organizer needs to confirm this requirement.</p>
            ) : (
              <Button
                type="button"
                variant="primary"
                className="mt-3"
                loading={pendingId === requirement.id}
                onClick={() => complete(requirement)}
              >
                I have completed this
              </Button>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-error text-sm">
          {error}
        </p>
      )}
    </section>
  );
}
