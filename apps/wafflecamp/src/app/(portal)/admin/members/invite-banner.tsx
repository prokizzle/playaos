"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CheckCircle, Mail, Users, X, XCircle } from "lucide-react";

import { isOk, type Result } from "@/lib/errors/result";

export interface InviteBannerActions {
  getUninvitedCount: () => Promise<Result<number>>;
  getUninvitedMembers: () => Promise<Result<{ id: string; name: string; email: string }[]>>;
  sendInviteToMember: (userId: string) => Promise<Result<void>>;
}

interface InviteBannerProps {
  initialCount: number;
  actions: InviteBannerActions;
}

interface QueueItem {
  id: string;
  name: string;
  email: string;
  status: "pending" | "sending" | "sent" | "failed";
  error?: string;
}

const POLL_INTERVAL = 30_000; // 30 seconds

/**
 * localStorage key for the "dismissed watermark" — the count at which the admin
 * last dismissed the banner. The banner reappears automatically when the live count
 * rises above this watermark (new imports). The watermark is lowered when invites are
 * sent so the banner reappears if new members are imported after a partial or full send.
 */
const DISMISS_LS_KEY = "invite-banner-dismissed-count";

function readDismissedCount(): number {
  if (typeof window === "undefined" || !("localStorage" in globalThis)) {
    return 0;
  }

  try {
    const stored = localStorage.getItem(DISMISS_LS_KEY);
    if (!stored) {
      return 0;
    }

    const parsed = Number(stored);
    if (!Number.isFinite(parsed)) {
      return 0;
    }

    return Math.max(0, Math.floor(parsed));
  } catch {
    return 0;
  }
}

function writeDismissedCount(n: number): void {
  if (typeof window === "undefined" || !("localStorage" in globalThis)) {
    return;
  }

  try {
    if (n <= 0) {
      localStorage.removeItem(DISMISS_LS_KEY);
    } else {
      localStorage.setItem(DISMISS_LS_KEY, String(n));
    }
  } catch {
    // private-browsing / storage quota — silently ignore
  }
}

export function InviteBanner({ initialCount, actions }: InviteBannerProps) {
  const previewModalRef = useRef<HTMLDialogElement>(null);
  const confirmModalRef = useRef<HTMLDialogElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const isMountedRef = useRef(true);

  const [count, setCount] = useState(initialCount);
  const [members, setMembers] = useState<{ id: string; name: string; email: string }[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [sending, setSending] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [individualError, setIndividualError] = useState<string | null>(null);
  /** Shown when loading the invite list for “Send all” fails (e.g. network or auth). */
  const [sendAllListError, setSendAllListError] = useState<string | null>(null);
  /** Shown when the periodic uninvited-count poll fails — avoids resetting the banner to 0 on error. */
  const [pollCountError, setPollCountError] = useState<string | null>(null);
  /**
   * The uninvited count at which the admin last dismissed the banner.
   * Banner is hidden while `0 < count <= dismissedCount`.
   * Initialised lazily from localStorage (client-only).
   */
  const [dismissedCount, setDismissedCount] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    return readDismissedCount();
  });

  const sent = queue.filter((q) => q.status === "sent").length;
  const failed = queue.filter((q) => q.status === "failed").length;
  const total = queue.length;
  const done = sent + failed;
  const isComplete = total > 0 && done === total;
  /** After Preview loads rows, confirm/send copy should match the table — not a stale polled banner count. */
  const effectiveInviteCount = members.length > 0 ? members.length : count;

  const lowerDismissedCount = useCallback((newCount: number) => {
    setDismissedCount((prev) => {
      if (prev > 0 && newCount < prev) {
        writeDismissedCount(newCount);
        return newCount;
      }
      return prev;
    });
  }, []);

  // Auto-scroll to the active "sending" row
  useEffect(() => {
    const sendingItem = queue.find((q) => q.status === "sending");
    if (!sendingItem || !scrollAreaRef.current) return;
    const el = scrollAreaRef.current.querySelector(`[data-id="${sendingItem.id}"]`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [queue]);

  // Poll for uninvited count (pauses while sending).
  // Clears cached preview members when count changes so effectiveInviteCount stays fresh.
  // Also lowers the dismiss watermark when invites are sent (count decreases) so that a
  // future import above the new count will re-show the banner.
  const pollCount = useCallback(async () => {
    if (sending) return;
    const countResult = await actions.getUninvitedCount();
    if (!isMountedRef.current) return;

    if (!isOk(countResult)) {
      setPollCountError(countResult.error);
      return;
    }
    setPollCountError(null);
    const newCount = countResult.data;
    setCount(newCount);
    setMembers((prev) => (prev.length > 0 && prev.length !== newCount ? [] : prev));
    lowerDismissedCount(newCount);
  }, [actions, lowerDismissedCount, sending]);

  useEffect(() => {
    isMountedRef.current = true;
    const id = setInterval(pollCount, POLL_INTERVAL);
    return () => {
      isMountedRef.current = false;
      clearInterval(id);
    };
  }, [pollCount]);

  /** Dismiss the banner until the uninvited count rises above the current value. */
  function handleDismiss() {
    setDismissedCount(count);
    writeDismissedCount(count);
  }

  // Hidden when count is 0 and no active send, OR when dismissed (count <= watermark)
  const isDismissed = count > 0 && count <= dismissedCount && total === 0 && !sendAllListError && !pollCountError;
  if (count === 0 && total === 0 && !sendAllListError && !pollCountError) return null;
  if (isDismissed) return null;

  async function handlePreview() {
    setIndividualError(null);
    setSendAllListError(null);
    setLoadingPreview(true);
    const membersResult = await actions.getUninvitedMembers();
    if (!isOk(membersResult)) {
      setSendAllListError(membersResult.error);
      setLoadingPreview(false);
      return;
    }
    const data = membersResult.data;
    setMembers(data);
    setCount(data.length);
    setLoadingPreview(false);
    previewModalRef.current?.showModal();
  }

  function handleConfirmSendAll() {
    previewModalRef.current?.close();
    confirmModalRef.current?.showModal();
  }

  async function handleSendAll() {
    confirmModalRef.current?.close();
    setSendAllListError(null);

    // Load members if not already loaded
    let targets = members;
    if (targets.length === 0) {
      const membersResult = await actions.getUninvitedMembers();
      if (!isOk(membersResult)) {
        setSendAllListError(membersResult.error);
        return;
      }
      targets = membersResult.data;
      setMembers(targets);
    }

    // Initialize queue
    const initialQueue: QueueItem[] = targets.map((m) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      status: "pending",
    }));
    setQueue(initialQueue);
    setSending(true);

    // Send one at a time with live status updates
    for (let i = 0; i < targets.length; i++) {
      const member = targets[i];

      setQueue((prev) => prev.map((q) => (q.id === member.id ? { ...q, status: "sending" } : q)));

      const res = await actions.sendInviteToMember(member.id);

      setQueue((prev) =>
        prev.map((q) =>
          q.id === member.id
            ? { ...q, status: isOk(res) ? "sent" : "failed", error: isOk(res) ? undefined : res.error }
            : q,
        ),
      );

      if (isOk(res)) {
        setMembers((prev) => prev.filter((m) => m.id !== member.id));
      }
    }

    setSending(false);

    // Refresh count after sending; lower dismiss watermark so future imports above
    // the new count will re-show the banner
    const countResult = await actions.getUninvitedCount();
    if (isOk(countResult)) {
      if (!isMountedRef.current) return;
      setPollCountError(null);
      const newCount = countResult.data;
      setCount(newCount);
      lowerDismissedCount(newCount);
    } else {
      setPollCountError(countResult.error);
    }
  }

  async function handleSendIndividual(userId: string) {
    setSendingId(userId);
    setIndividualError(null);
    const res = await actions.sendInviteToMember(userId);
    setSendingId(null);
    if (isOk(res)) {
      setMembers((prev) => prev.filter((m) => m.id !== userId));
      setCount((prev) => {
        const nextCount = Math.max(0, prev - 1);
        lowerDismissedCount(nextCount);
        return nextCount;
      });
    } else {
      setIndividualError(res.error);
    }
  }

  return (
    <>
      {sendAllListError && (
        <div role="alert" className="alert alert-error shadow-sm">
          <XCircle className="h-5 w-5 shrink-0" />
          <span className="flex-1">{sendAllListError}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSendAllListError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {pollCountError && (
        <div role="alert" className="alert alert-warning shadow-sm">
          <XCircle className="h-5 w-5 shrink-0" />
          <span className="flex-1">Could not refresh invite count: {pollCountError}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPollCountError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {/* Banner */}
      <div className="alert alert-info flex-wrap shadow-sm">
        <Users className="hidden h-5 w-5 sm:block" />
        <div className="flex-1 basis-full sm:basis-auto">
          {isComplete ? (
            <span>
              Sent {sent} invite{sent !== 1 ? "s" : ""} successfully.
              {failed > 0 ? ` ${failed} failed.` : ""}
            </span>
          ) : sending ? (
            <span>
              Sending invites... {done}/{total}
            </span>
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
          {count > 0 && !sending && !isComplete && (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={handlePreview} disabled={loadingPreview}>
                {loadingPreview ? <span className="loading loading-spinner loading-xs" /> : "Preview"}
              </button>
              <button type="button" className="btn btn-primary btn-sm sm:btn-md" onClick={handleConfirmSendAll}>
                <Mail className="h-4 w-4" />
                <span className="hidden sm:inline">Send All</span> Invites
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-square"
                onClick={handleDismiss}
                title="Dismiss — banner reappears if new uninvited members are imported"
                aria-label="Dismiss invite banner"
              >
                <X className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Queue Status */}
      {total > 0 && (
        <div className="rounded-box border border-base-300 bg-base-100 p-4">
          {/* Progress bar + dismiss */}
          <div className="mb-3 flex items-center gap-3">
            <progress className="progress progress-primary w-full" value={done} max={total} />
            <span className="whitespace-nowrap text-base-content/60 text-sm">
              {done}/{total}
            </span>
            {isComplete && (
              <button
                type="button"
                className="btn btn-ghost btn-xs btn-square"
                onClick={() => setQueue([])}
                title="Dismiss"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Individual statuses — scrollable, auto-scrolls to active row */}
          <div ref={scrollAreaRef} className="max-h-48 space-y-1 overflow-y-auto">
            {queue.map((item) => (
              <div key={item.id} data-id={item.id} className="flex items-center gap-2 text-sm">
                {item.status === "pending" && <span className="h-4 w-4" />}
                {item.status === "sending" && <span className="loading loading-spinner loading-xs" />}
                {item.status === "sent" && <CheckCircle className="h-4 w-4 text-success" />}
                {item.status === "failed" && <XCircle className="h-4 w-4 text-error" />}
                <span className={item.status === "pending" ? "text-base-content/40" : ""}>
                  {item.name} ({item.email})
                </span>
                {item.error && <span className="text-error text-xs">— {item.error}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Preview Modal */}
      <dialog ref={previewModalRef} className="modal" onClose={() => setIndividualError(null)}>
        <div className="modal-box max-w-lg">
          <h3 className="font-bold text-lg">Uninvited Members ({members.length})</h3>
          {individualError && (
            <div role="alert" className="alert alert-error mt-2 text-sm">
              {individualError}
            </div>
          )}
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
            This will send a welcome email to <strong>{effectiveInviteCount}</strong>
            {` imported member${effectiveInviteCount !== 1 ? "s" : ""} who haven't been invited yet. This action cannot be undone.`}
          </p>
          <div className="modal-action">
            <form method="dialog">
              <button type="submit" className="btn btn-ghost">
                Cancel
              </button>
            </form>
            <button type="button" onClick={handleSendAll} className="btn btn-primary">
              <Mail className="h-4 w-4" />
              Send {effectiveInviteCount} Invite{effectiveInviteCount !== 1 ? "s" : ""}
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
