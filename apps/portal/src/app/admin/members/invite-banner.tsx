"use client";

import { useEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { Mail, Users, X } from "lucide-react";

export interface InviteBannerActions {
  getUninvitedMembers: () => Promise<{ id: string; name: string; email: string }[]>;
  sendInviteBroadcast: () => Promise<{ sent: number; failed: number; error?: string }>;
  sendInviteToMember: (userId: string) => Promise<{ success: boolean; error?: string }>;
}

interface InviteBannerProps {
  count: number;
  actions: InviteBannerActions;
  storageScope: string;
}

const DISMISS_LS_KEY_PREFIX = "invite-banner-dismissed-count";

function dismissedCountKey(storageScope: string): string {
  return `${DISMISS_LS_KEY_PREFIX}:${storageScope}`;
}

function readDismissedCount(storageScope: string): number {
  if (typeof window === "undefined") return 0;

  try {
    const parsed = Number(localStorage.getItem(dismissedCountKey(storageScope)));
    return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
  } catch {
    return 0;
  }
}

function writeDismissedCount(storageScope: string, count: number): void {
  if (typeof window === "undefined") return;

  try {
    const key = dismissedCountKey(storageScope);
    if (count <= 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, String(count));
    }
  } catch {
    // Storage can fail in private browsing; dismissal is optional UI state.
  }
}

export function InviteBanner({ count, actions, storageScope }: InviteBannerProps) {
  const router = useRouter();
  const previewModalRef = useRef<HTMLDialogElement>(null);
  const confirmModalRef = useRef<HTMLDialogElement>(null);

  const [dismissedCount, setDismissedCount] = useState(() => readDismissedCount(storageScope));
  const [members, setMembers] = useState<{ id: string; name: string; email: string }[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [result, setResult] = useState<{ sent?: number; failed?: number; error?: string } | null>(null);

  useEffect(() => {
    setDismissedCount(() => {
      const scopedDismissedCount = readDismissedCount(storageScope);
      if (count < scopedDismissedCount) {
        writeDismissedCount(storageScope, count);
        return count;
      }
      return scopedDismissedCount;
    });
  }, [count, storageScope]);

  const bannerClassName = result?.error
    ? "alert alert-error"
    : (result?.failed ?? 0) > 0
      ? "alert alert-warning"
      : result
        ? "alert alert-success"
        : "alert alert-info";

  const isDismissed = count > 0 && count <= dismissedCount;

  if ((count === 0 && !result) || isDismissed) return null;

  function lowerDismissedCount(newCount: number) {
    setDismissedCount((prev) => {
      if (prev > 0 && newCount < prev) {
        writeDismissedCount(storageScope, newCount);
        return newCount;
      }
      return prev;
    });
  }

  function handleDismiss() {
    setResult(null);
    setDismissedCount(count);
    writeDismissedCount(storageScope, count);
  }

  async function handlePreview() {
    setLoadingPreview(true);
    const data = await actions.getUninvitedMembers();
    setMembers(data);
    setLoadingPreview(false);
    previewModalRef.current?.showModal();
  }

  function handleConfirmSendAll() {
    previewModalRef.current?.close();
    confirmModalRef.current?.showModal();
  }

  async function handleSendAll() {
    confirmModalRef.current?.close();
    setSending(true);
    setResult(null);
    const res = await actions.sendInviteBroadcast();
    setResult(res);
    setSending(false);
    if (!res.error) {
      lowerDismissedCount(Math.max(0, count - (res.sent ?? 0)));
    }
    router.refresh();
  }

  async function handleSendIndividual(userId: string) {
    setSendingId(userId);
    const res = await actions.sendInviteToMember(userId);
    setSendingId(null);
    if (res.success) {
      setMembers((prev) => prev.filter((m) => m.id !== userId));
      lowerDismissedCount(Math.max(0, count - 1));
      router.refresh();
    }
  }

  return (
    <>
      {/* Banner */}
      <div className={bannerClassName} role={result ? "alert" : "status"} aria-live={result ? "assertive" : "polite"}>
        <Users className="h-5 w-5" />
        <div className="flex-1">
          {result ? (
            result.error ? (
              <span className="text-error">Failed to send invites: {result.error}</span>
            ) : (
              <span>
                Sent {result.sent} invite{result.sent !== 1 ? "s" : ""} successfully.
                {result.failed ? ` ${result.failed} failed.` : ""}
              </span>
            )
          ) : (
            <span>
              <strong>
                {count} imported member{count !== 1 ? "s" : ""}
              </strong>{" "}
              haven&apos;t been invited yet.
            </span>
          )}
        </div>
        <div className="flex gap-2">
          {count > 0 && (
            <>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={handlePreview}
                disabled={loadingPreview || sending}
              >
                {loadingPreview ? <span className="loading loading-spinner loading-xs" /> : "Preview"}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleConfirmSendAll}
                disabled={sending}
              >
                {sending ? (
                  <>
                    <span className="loading loading-spinner loading-xs" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Mail className="h-4 w-4" />
                    Send All Invites
                  </>
                )}
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-square btn-ghost btn-sm"
            onClick={handleDismiss}
            aria-label="Dismiss invite banner"
            title="Dismiss invite banner"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Preview Modal */}
      <dialog ref={previewModalRef} className="modal">
        <div className="modal-box max-w-lg">
          <h3 className="font-bold text-lg">Uninvited Members ({members.length})</h3>
          <div className="max-h-80 overflow-y-auto py-4">
            {members.length === 0 ? (
              <p className="text-base-content/60">No uninvited members found.</p>
            ) : (
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.id}>
                      <td>{m.name}</td>
                      <td className="text-base-content/60 text-sm">{m.email}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() => handleSendIndividual(m.id)}
                          disabled={sendingId === m.id}
                        >
                          {sendingId === m.id ? (
                            <span className="loading loading-spinner loading-xs" />
                          ) : (
                            <Mail className="h-3 w-3" />
                          )}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="modal-action">
            {members.length > 0 && (
              <button type="button" className="btn btn-primary" onClick={handleConfirmSendAll}>
                <Mail className="h-4 w-4" />
                Send All ({members.length})
              </button>
            )}
            <form method="dialog">
              <button type="submit" className="btn">
                Close
              </button>
            </form>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>

      {/* Confirmation Modal */}
      <dialog ref={confirmModalRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">Send welcome emails?</h3>
          <p className="py-4 text-base-content/60">
            This will send a welcome email to <strong>{count}</strong> imported member{count !== 1 ? "s" : ""} who
            haven&apos;t been invited yet. This action cannot be undone.
          </p>
          <div className="modal-action">
            <form method="dialog">
              <button type="submit" className="btn btn-ghost">
                Cancel
              </button>
            </form>
            <button type="button" onClick={handleSendAll} className="btn btn-primary">
              <Mail className="h-4 w-4" />
              Send {count} Invite{count !== 1 ? "s" : ""}
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
