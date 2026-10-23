"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { RefreshCw } from "lucide-react";

import type { Result } from "@/lib/errors/result";

interface RefreshResult {
  givebutter_active: boolean;
  givebutter_used: number;
}

interface RefreshScholarshipButtonProps {
  action: (scholarshipId: string) => Promise<Result<RefreshResult>>;
  disabled?: boolean;
  scholarshipId: string;
}

type Message = {
  kind: "success" | "error";
  text: string;
};

export function RefreshScholarshipButton({ action, disabled = false, scholarshipId }: RefreshScholarshipButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<Message | null>(null);

  const refresh = () => {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await action(scholarshipId);
        if (!result.success) {
          setMessage({ kind: "error", text: result.error });
          return;
        }

        const activeLabel = result.data.givebutter_active ? "active" : "inactive";
        setMessage({
          kind: "success",
          text: `Synced: ${activeLabel}, used ${result.data.givebutter_used}`,
        });
        router.refresh();
      } catch (error) {
        setMessage({ kind: "error", text: error instanceof Error ? error.message : "Refresh failed" });
      }
    });
  };

  return (
    <div className="flex flex-col items-start gap-0.5">
      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={refresh}
        disabled={disabled || isPending}
        title="Refresh Givebutter snapshot"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${isPending ? "animate-spin" : ""}`} aria-hidden="true" />
        {isPending ? "Refreshing" : "Refresh"}
      </button>
      {message && (
        <span
          role={message.kind === "error" ? "alert" : "status"}
          className={`max-w-[11rem] text-[11px] leading-tight ${
            message.kind === "error" ? "text-error" : "text-success"
          }`}
        >
          {message.text}
        </span>
      )}
    </div>
  );
}
