"use client";

import { useRef, useState } from "react";

import type { NotificationLogEntry } from "@playa-os/portal-data/notifications/log-types";
import { logError } from "@playa-os/portal-infra/errors/logger";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button, Card } from "@playaos/ui-kit";

export interface NotificationComposerActions {
  sendPushNotification: (input: {
    audience: "member" | "admin";
    title: string;
    body: string;
  }) => Promise<Result<{ recipients: number }>>;
}

interface NotificationComposerProps {
  actions: NotificationComposerActions;
  history: NotificationLogEntry[];
}

const AUDIENCES = [
  { value: "member", label: "Members", description: "All camp members" },
  { value: "admin", label: "Admins", description: "Camp admins" },
] as const;

type Audience = (typeof AUDIENCES)[number]["value"];

export function NotificationComposer({ actions, history }: NotificationComposerProps) {
  const [audience, setAudience] = useState<Audience>("member");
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
        audience,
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
      logError(err, { action: "notificationComposer.send" });
      setResult({ type: "error", message: "Failed to send notification. Please try again." });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Composer */}
      <Card title="Compose Notification" className="shadow-sm">
        <div className="space-y-4">
          <fieldset className="fieldset">
            <label htmlFor="audience" className="fieldset-legend">
              Audience
            </label>
            <select
              id="audience"
              className="select select-bordered w-full"
              value={audience}
              onChange={(e) => setAudience(e.target.value as Audience)}
            >
              {AUDIENCES.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
            <p className="text-base-content/60 text-xs">{AUDIENCES.find((a) => a.value === audience)?.description}</p>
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

          <Button type="button" variant="primary" disabled={sending} onClick={handleSendClick}>
            {sending ? (
              <>
                <span className="loading loading-spinner loading-sm" />
                Sending...
              </>
            ) : (
              "Send Notification"
            )}
          </Button>
        </div>
      </Card>

      {/* Confirmation modal */}
      <dialog ref={confirmRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">Confirm Send</h3>
          <p className="py-4">
            Send this notification to <strong>{AUDIENCES.find((a) => a.value === audience)?.label}</strong>?
          </p>
          <div className="rounded bg-base-200 p-3">
            <p className="font-semibold">{title}</p>
            <p className="text-sm">{body}</p>
          </div>
          <div className="modal-action">
            <form method="dialog">
              <Button type="submit">Cancel</Button>
            </form>
            <Button type="button" variant="primary" onClick={handleConfirmSend}>
              Confirm &amp; Send
            </Button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>

      {/* History */}
      {history.length > 0 && (
        <Card title="Recent Notifications" className="shadow-sm">
          <div className="overflow-x-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Audience</th>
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
                    <td className="text-sm">{(entry.data as { audience?: string })?.audience || entry.category}</td>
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
        </Card>
      )}
    </div>
  );
}
