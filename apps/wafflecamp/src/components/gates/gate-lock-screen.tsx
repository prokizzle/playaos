"use client";

import Link from "next/link";

import { ArrowRight, Lock } from "lucide-react";

import { useShellHref } from "@/components/member/shell-scope";
import type { GateRequirement, GateResult } from "@/lib/gates";

interface GateLockScreenProps {
  gate: GateResult;
  title?: string;
  description?: string;
}

function RequirementRow({ requirement }: { requirement: GateRequirement }) {
  const isComplete = requirement.status === "complete";
  // Links from a shell rendered for an event carry it (#2509 review).
  const shellHref = useShellHref();

  return (
    <div className={`flex items-center gap-4 rounded-lg p-4 ${isComplete ? "bg-success/10" : "bg-base-200"}`}>
      <div
        className={`flex h-8 w-8 items-center justify-center rounded-full ${
          isComplete ? "bg-success text-success-content" : "bg-base-300 text-base-content"
        }`}
      >
        {isComplete ? "✓" : "○"}
      </div>
      <div className="flex-1">
        <p className={`font-medium ${isComplete ? "text-success line-through" : ""}`}>{requirement.label}</p>
      </div>
      {!isComplete && requirement.actionUrl && (
        <Link href={shellHref(requirement.actionUrl)} className="btn btn-primary btn-sm gap-2">
          {requirement.actionLabel || "Complete"}
          <ArrowRight className="h-4 w-4" />
        </Link>
      )}
    </div>
  );
}

export function GateLockScreen({ gate, title, description }: GateLockScreenProps) {
  const shellHref = useShellHref();
  const defaultTitles: Record<string, string> = {
    active: "Complete Your Registration",
    shift: "Set Your Travel Dates",
    shelter: "Complete RV Requirements",
  };

  const defaultDescriptions: Record<string, string> = {
    active: "Please complete the following requirements to access this feature.",
    shift: "We need to know when you'll be at camp to show you eligible shifts.",
    shelter: "RV placement requires additional information for infrastructure planning.",
  };

  return (
    <div className="container flex items-center justify-center py-12">
      <div className="card w-full max-w-lg bg-base-100 shadow">
        <div className="card-body text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-warning/20">
            <Lock className="h-8 w-8 text-warning" />
          </div>
          <h2 className="card-title justify-center text-xl">{title || defaultTitles[gate.gate] || "Access Locked"}</h2>
          <p className="text-base-content/60">{description || defaultDescriptions[gate.gate] || gate.message}</p>

          <div className="mt-4 space-y-3">
            {gate.requirements.map((req) => (
              <RequirementRow key={req.id} requirement={req} />
            ))}

            <div className="pt-4 text-center">
              <Link href={shellHref("/member/dashboard")} className="btn btn-ghost btn-sm">
                ← Back to Dashboard
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
