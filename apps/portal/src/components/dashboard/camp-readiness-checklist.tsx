"use client";

import Link from "next/link";

import type { GateRequirement, GateResult } from "@playa-os/portal-data/gates";
import { Button } from "@playaos/ui-kit";
import { CheckCircle2, Circle, Clock, PartyPopper } from "lucide-react";

interface CampReadinessChecklistProps {
  gates: {
    active: GateResult;
    profile: GateResult;
    shift: GateResult;
    shelter: GateResult;
    admin: GateResult;
    overallReadiness: number;
  };
}

function StatusIcon({ status }: { status: "complete" | "pending" | "incomplete" }) {
  switch (status) {
    case "complete":
      return <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />;
    case "pending":
      return <Clock className="h-5 w-5 shrink-0 text-warning" />;
    case "incomplete":
      return <Circle className="h-5 w-5 shrink-0 text-base-content/30" />;
  }
}

function RequirementItem({ requirement }: { requirement: GateRequirement }) {
  const isExternalUrl = requirement.actionUrl?.startsWith("http");

  return (
    <li className="flex items-center gap-3 py-2">
      <StatusIcon status={requirement.status} />
      <span
        className={`flex-1 ${requirement.status === "complete" ? "text-base-content/60 line-through" : "text-base-content"}`}
      >
        {requirement.label}
      </span>
      {requirement.actionUrl &&
        requirement.status !== "complete" &&
        (isExternalUrl ? (
          <Button asChild variant="primary" size="xs">
            <a href={requirement.actionUrl} target="_blank" rel="noopener noreferrer">
              {requirement.actionLabel || "Complete"}
            </a>
          </Button>
        ) : (
          <Button asChild variant="primary" size="xs">
            <Link href={requirement.actionUrl}>{requirement.actionLabel || "Complete"}</Link>
          </Button>
        ))}
    </li>
  );
}

function GateSection({ title, gate }: { title: string; gate: GateResult }) {
  const incomplete = gate.requirements.filter((r) => r.status !== "complete");
  if (incomplete.length === 0) return null;

  const completedCount = gate.requirements.filter((r) => r.status === "complete").length;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-sm">{title}</h3>
        <span className="badge badge-sm badge-ghost">
          {completedCount}/{gate.requirements.length}
        </span>
      </div>
      <ul className="divide-y divide-base-200">
        {incomplete.map((req) => (
          <RequirementItem key={req.id} requirement={req} />
        ))}
      </ul>
    </div>
  );
}

export function CampReadinessChecklist({ gates }: CampReadinessChecklistProps) {
  const { active, shift, shelter, admin, overallReadiness } = gates;

  // Determine overall status color
  const getProgressColor = () => {
    if (overallReadiness === 100) return "progress-success";
    if (overallReadiness >= 50) return "progress-warning";
    return "progress-error";
  };

  // Check if user has admin requirements (non-empty requirements list)
  const hasAdminRequirements = admin.requirements.length > 0;

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <div className="flex items-center justify-between pb-3">
          <h2 className="card-title text-lg">Camp Readiness</h2>
          <span className="font-bold text-2xl">{overallReadiness}%</span>
        </div>
        <div className="w-full">
          <progress className={`progress ${getProgressColor()} w-full`} value={overallReadiness} max="100" />
        </div>

        <div className="mt-4 space-y-6">
          <GateSection title="Account Status" gate={active} />
          <GateSection title="Profile Completion" gate={gates.profile} />
          <GateSection title="Shift Eligibility" gate={shift} />
          <GateSection title="Shelter Placement" gate={shelter} />
          {hasAdminRequirements && <GateSection title="Admin Setup" gate={admin} />}

          {overallReadiness === 100 && (
            <div className="py-4 text-center">
              <div className="flex items-center justify-center gap-2 font-medium text-lg text-success">
                <PartyPopper className="h-5 w-5" /> You&apos;re all set for camp!
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
