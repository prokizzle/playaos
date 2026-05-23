"use client";

import { useState, useTransition } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Bell, Send } from "lucide-react";

interface PublishStats {
  notificationsSent?: number;
  notificationsFailed?: number;
  totalMembers?: number;
}

type PublishResult =
  | Result<PublishStats>
  | ({
      success?: boolean;
      error?: string;
    } & PublishStats);

interface PublishShiftsButtonProps {
  onPublish: () => Promise<PublishResult>;
}

/**
 * Button to publish shift assignments by sending email notifications to all assigned members.
 * Per NotebookLM: Publish/Notify button
 */
export function PublishShiftsButton({ onPublish }: PublishShiftsButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<{
    success?: boolean;
    error?: string;
    notificationsSent?: number;
    notificationsFailed?: number;
    totalMembers?: number;
  } | null>(null);

  function handleOpenDialog() {
    setResult(null);
    setIsOpen(true);
  }

  function handleCloseDialog() {
    setIsOpen(false);
    setResult(null);
  }

  function handleConfirm() {
    startTransition(async () => {
      const res = normalizePublishResult(await onPublish());
      setResult(res);
    });
  }

  return (
    <>
      <button type="button" className="btn btn-primary btn-sm" onClick={handleOpenDialog}>
        <Bell className="h-4 w-4" />
        Publish & Notify
      </button>

      {/* Confirmation Modal */}
      <dialog className={`modal ${isOpen ? "modal-open" : ""}`}>
        <div className="modal-box">
          <h3 className="flex items-center gap-2 font-bold text-lg">
            <Send className="h-5 w-5" />
            Publish Shift Assignments
          </h3>

          {!result ? (
            <>
              <p className="py-4">
                This will send email notifications to all members with confirmed shift assignments, informing them of
                their scheduled shifts.
              </p>
              <p className="mb-4 text-base-content/70 text-sm">
                Make sure all shift assignments are finalized before publishing.
              </p>

              <div className="modal-action">
                <button type="button" className="btn btn-ghost" onClick={handleCloseDialog} disabled={isPending}>
                  Cancel
                </button>
                <button type="button" className="btn btn-primary" onClick={handleConfirm} disabled={isPending}>
                  {isPending ? (
                    <>
                      <span className="loading loading-spinner loading-sm" />
                      Sending...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      Send Notifications
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <>
              {result.success ? (
                <div className="py-4">
                  <div className="alert alert-success mb-4">
                    <Bell className="h-5 w-5" />
                    <span>Notifications sent successfully!</span>
                  </div>
                  <div className="stats stats-vertical lg:stats-horizontal w-full shadow">
                    <div className="stat">
                      <div className="stat-title">Sent</div>
                      <div className="stat-value text-success">{result.notificationsSent}</div>
                    </div>
                    {result.notificationsFailed !== undefined && result.notificationsFailed > 0 && (
                      <div className="stat">
                        <div className="stat-title">Failed</div>
                        <div className="stat-value text-error">{result.notificationsFailed}</div>
                      </div>
                    )}
                    <div className="stat">
                      <div className="stat-title">Members</div>
                      <div className="stat-value">{result.totalMembers}</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-4">
                  <div className="alert alert-error">
                    <span>{result.error || "Failed to send notifications"}</span>
                  </div>
                </div>
              )}

              <div className="modal-action">
                <button type="button" className="btn" onClick={handleCloseDialog}>
                  Close
                </button>
              </div>
            </>
          )}
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="button" onClick={handleCloseDialog}>
            close
          </button>
        </form>
      </dialog>
    </>
  );
}

function normalizePublishResult(result: PublishResult) {
  if (!result.success) {
    return result;
  }

  const stats = "data" in result ? result.data : result;
  const totalMembers = stats.totalMembers ?? 0;
  return {
    success: true,
    notificationsSent: stats.notificationsSent ?? totalMembers,
    notificationsFailed: stats.notificationsFailed ?? 0,
    totalMembers,
  };
}
