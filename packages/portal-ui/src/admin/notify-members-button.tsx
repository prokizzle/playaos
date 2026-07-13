"use client";

import { useState, useTransition } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { Bell, Send } from "lucide-react";

interface NotifyStats {
  notificationsSent?: number;
  notificationsFailed?: number;
  totalMembers?: number;
}

type NotifyResult =
  | Result<NotifyStats>
  | ({
      success?: boolean;
      error?: string;
    } & NotifyStats);

interface NotifyMembersButtonProps {
  onNotify: () => Promise<NotifyResult>;
}

/**
 * Button to notify members with confirmed shift assignments (push). Shifts are visible to members
 * as soon as they're created — this only sends the assignment notification.
 */
export function NotifyMembersButton({ onNotify }: NotifyMembersButtonProps) {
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
      const res = normalizeNotifyResult(await onNotify());
      setResult(res);
    });
  }

  return (
    <>
      <Button variant="primary" size="sm" onClick={handleOpenDialog}>
        <Bell className="h-4 w-4" />
        Notify Members
      </Button>

      {/* Confirmation Modal */}
      <dialog className={`modal ${isOpen ? "modal-open" : ""}`}>
        <div className="modal-box">
          <h3 className="flex items-center gap-2 font-bold text-lg">
            <Send className="h-5 w-5" />
            Notify Assigned Members
          </h3>

          {!result ? (
            <>
              <p className="py-4">
                This will send a push notification to all members with confirmed shift assignments, letting them know
                their shifts are scheduled.
              </p>
              <p className="mb-4 text-base-content/70 text-sm">Only members with confirmed assignments are notified.</p>

              <div className="modal-action">
                <Button type="button" variant="ghost" onClick={handleCloseDialog} disabled={isPending}>
                  Cancel
                </Button>
                <Button type="button" variant="primary" onClick={handleConfirm} disabled={isPending}>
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
                </Button>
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
                <Button type="button" onClick={handleCloseDialog}>
                  Close
                </Button>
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

function normalizeNotifyResult(result: NotifyResult) {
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
