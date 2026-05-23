"use client";

import { useRef, useState } from "react";

import type { NotificationLogEntry } from "@playa-os/portal-data/notifications/log-types";
import type { Result } from "@playa-os/portal-infra/errors/result";

export interface NotificationComposerActions {
  sendPushNotification: (input: {
    segments: string[];
    title: string;
    body: string;
  }) => Promise<Result<{ recipients: number }>>;
}

interface NotificationComposerProps {
  actions: NotificationComposerActions;
  history: NotificationLogEntry[];
}

const SEGMENTS = [
  {
    value: "Subscribed Users",
    label: "Subscribed Users",
    description: "All users who have opted in to push notifications",
  },
  { value: "Active Users", label: "Active Users", description: "Users who have opened the app recently" },
  { value: "Inactive Users", label: "Inactive Users", description: "Users who haven't opened the app recently" },
];

export function NotificationComposer({ actions, history }: NotificationComposerProps) {
  const [segment, setSegment] = useState(SEGMENTS[0].value);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);

  function handleSendClick() {
    setResult(null);
    if (!title.trim()) {
      setResult({ type: "error", message: "Title is required" });
      return;
    }
    if (!body.trim()) {
      setResult({ type: "error", message: "Body is required" });
      return;
    }
    confirmRef.current?.showModal();
  }

  async function handleConfirmSend() {
    confirmRef.current?.close();
    setSending(true);
    setResult(null);

    try {
      const res = await actions.sendPushNotification({
        segments: [segment],
        title: title.trim(),
        body: body.trim(),
      });

      if (res.success) {
        setResult({
          type: "success",
          message: `Notification sent to ${res.data.recipients} recipient${res.data.recipients !== 1 ? "s" : ""}`,
        });
        setTitle("");
        setBody("");
      } else {
        setResult({ type: "error", message: res.error });
      }
    } catch (err) {
      // Action threw instead of returning Result — keep the loading state
      // resettable so the button isn't stuck disabled.
      const msg = err instanceof Error ? err.message : "Failed to send notification";
      setResult({ type: "error", message: msg });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Composer */}
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">Compose Push Notification</h2>

          <div className="space-y-4">
            <fieldset className="fieldset">
              <label htmlFor="segment" className="fieldset-legend">
                Audience Segment
              </label>
              <select
                id="segment"
                className="select select-bordered w-full"
                value={segment}
                onChange={(e) => setSegment(e.target.value)}
              >
                {SEGMENTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <p className="text-base-content/60 text-xs">{SEGMENTS.find((s) => s.value === segment)?.description}</p>
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="title" className="fieldset-legend">
                Title
              </label>
              <input
                id="title"
                className="input input-bordered w-full"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={100}
                placeholder="Notification title"
              />
              <p className="text-right text-base-content/40 text-xs">{title.length}/100</p>
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="body" className="fieldset-legend">
                Message
              </label>
              <textarea
                id="body"
                className="textarea textarea-bordered min-h-[120px] w-full"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={500}
                placeholder="Notification message"
              />
              <p className="text-right text-base-content/40 text-xs">{body.length}/500</p>
            </fieldset>

            {result && (
              <div
                className={`rounded p-3 ${
                  result.type === "success" ? "bg-success/10 text-success" : "bg-error/10 text-error"
                }`}
              >
                {result.message}
              </div>
            )}

            <button type="button" className="btn btn-primary" disabled={sending} onClick={handleSendClick}>
              {sending ? (
                <>
                  <span className="loading loading-spinner loading-sm" />
                  Sending...
                </>
              ) : (
                "Send Notification"
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation modal */}
      <dialog ref={confirmRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">Confirm Send</h3>
          <p className="py-4">
            Send this push notification to <strong>{segment}</strong>?
          </p>
          <div className="rounded bg-base-200 p-3">
            <p className="font-semibold">{title}</p>
            <p className="text-sm">{body}</p>
          </div>
          <div className="modal-action">
            <form method="dialog">
              <button type="submit" className="btn">
                Cancel
              </button>
            </form>
            <button type="button" className="btn btn-primary" onClick={handleConfirmSend}>
              Confirm &amp; Send
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>

      {/* History */}
      {history.length > 0 && (
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <h2 className="card-title">Recent Notifications</h2>
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Segment</th>
                    <th>Status</th>
                    <th>Sent</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        <div className="font-medium">{entry.title}</div>
                        <div className="max-w-xs truncate text-base-content/60 text-xs">{entry.body}</div>
                      </td>
                      <td className="text-sm">
                        {(entry.data as { segments?: string[] })?.segments?.join(", ") || entry.category}
                      </td>
                      <td>
                        <span
                          className={`badge badge-sm ${
                            entry.status === "sent"
                              ? "badge-success"
                              : entry.status === "failed"
                                ? "badge-error"
                                : "badge-warning"
                          }`}
                        >
                          {entry.status}
                        </span>
                      </td>
                      <td className="text-sm">
                        {entry.sent_at
                          ? new Date(entry.sent_at).toLocaleDateString()
                          : new Date(entry.created_at).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
