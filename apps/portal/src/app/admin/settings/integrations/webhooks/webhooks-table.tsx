"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";
import { Check, ChevronDown, ChevronRight, Copy, Loader2 } from "lucide-react";

import { WebhookDeliveries } from "./webhook-deliveries";
import { WEBHOOK_EVENT_OPTIONS } from "./webhook-event-options";
import type {
  RotateWebhookSecretResult,
  UpdateWebhookEndpointInput,
  WebhookDeliveryListItem,
  WebhookEndpointListItem,
} from "./webhooks-actions";

interface UpdateResult {
  success: boolean;
  data?: WebhookEndpointListItem;
  error?: string;
}

interface RotateResult {
  success: boolean;
  data?: RotateWebhookSecretResult;
  error?: string;
}

interface DeleteResult {
  success: boolean;
  error?: string;
}

interface DeliveriesResult {
  success: boolean;
  data?: WebhookDeliveryListItem[];
  error?: string;
}

interface WebhooksTableProps {
  endpoints: WebhookEndpointListItem[];
  updateAction: (input: UpdateWebhookEndpointInput) => Promise<UpdateResult>;
  rotateAction: (id: string) => Promise<RotateResult>;
  deleteAction: (id: string) => Promise<DeleteResult>;
  listDeliveriesAction: (endpointId: string) => Promise<DeliveriesResult>;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString();
}

function eventFilterLabel(filters: string[]): string {
  if (filters.length === 0) return "All events";
  return filters.join(", ");
}

interface EditState {
  url: string;
  // The single-select edits one filter; `eventFilters` keeps the row's original
  // array so editing url/active doesn't truncate a multi-filter subscription.
  eventFilter: string;
  eventFilters: string[];
  eventFilterDirty: boolean;
  isActive: boolean;
}

export function WebhooksTable({
  endpoints,
  updateAction,
  rotateAction,
  deleteAction,
  listDeliveriesAction,
}: WebhooksTableProps) {
  const router = useRouter();
  const [expandedDeliveries, setExpandedDeliveries] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editState, setEditState] = useState<EditState | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rotatedSecret, setRotatedSecret] = useState<string | null>(null);
  const [secretCopied, setSecretCopied] = useState(false);
  const [, startTransition] = useTransition();
  const triggerRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const dismissButtonRef = useRef<HTMLButtonElement | null>(null);

  const dismissSecretModal = useCallback(() => {
    setRotatedSecret(null);
    setSecretCopied(false);
    queueMicrotask(() => triggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!rotatedSecret) return;

    const dialog = dialogRef.current;
    if (!dialog) return;

    dismissButtonRef.current?.focus();

    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        dismissSecretModal();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = dialog?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusables || focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [rotatedSecret, dismissSecretModal]);

  if (endpoints.length === 0) {
    return <p className="text-base-content/60 text-sm">No webhook endpoints configured yet. Create one below.</p>;
  }

  function startEdit(endpoint: WebhookEndpointListItem) {
    setError(null);
    setEditingId(endpoint.id);
    setEditState({
      url: endpoint.url,
      // The UI offers a single event-filter select; preserve the original array
      // and only overwrite it if the admin actually changes the select.
      eventFilter: endpoint.eventFilters[0] ?? "",
      eventFilters: endpoint.eventFilters,
      eventFilterDirty: false,
      isActive: endpoint.isActive,
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setEditState(null);
  }

  async function saveEdit(id: string) {
    if (!editState) return;
    setBusyId(id);
    setError(null);
    try {
      const result = await updateAction({
        id,
        url: editState.url,
        // Only replace the stored filters if the admin changed the select;
        // otherwise keep the original array intact (avoids truncating to one).
        eventFilters: editState.eventFilterDirty
          ? editState.eventFilter
            ? [editState.eventFilter]
            : []
          : editState.eventFilters,
        isActive: editState.isActive,
      });
      if (result.success) {
        cancelEdit();
        startTransition(() => router.refresh());
      } else {
        setError(result.error ?? "Failed to update endpoint");
      }
    } catch {
      setError("Failed to update endpoint");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRotate(id: string) {
    if (!window.confirm("Rotate this endpoint's signing secret? The current secret will stop working immediately.")) {
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const result = await rotateAction(id);
      if (result.success && result.data) {
        triggerRef.current = document.activeElement as HTMLElement | null;
        setRotatedSecret(result.data.secret);
        startTransition(() => router.refresh());
      } else {
        setError(result.error ?? "Failed to rotate secret");
      }
    } catch {
      setError("Failed to rotate secret");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("Delete this webhook endpoint? Its delivery history will also be removed.")) {
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const result = await deleteAction(id);
      if (result.success) {
        if (expandedDeliveries === id) setExpandedDeliveries(null);
        startTransition(() => router.refresh());
      } else {
        setError(result.error ?? "Failed to delete endpoint");
      }
    } catch {
      setError("Failed to delete endpoint");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-3">
      {error && (
        <div className="alert alert-error alert-sm">
          <span>{error}</span>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="table-sm table">
          <thead>
            <tr>
              <th />
              <th>URL</th>
              <th>Events</th>
              <th>Active</th>
              <th>Failures</th>
              <th>Last delivery</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {endpoints.map((e) => {
              const isEditing = editingId === e.id;
              const isBusy = busyId === e.id;
              const deliveriesOpen = expandedDeliveries === e.id;
              return (
                <FragmentRow key={e.id}>
                  <tr>
                    <td>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={deliveriesOpen ? "Hide deliveries" : "Show deliveries"}
                        onClick={() => setExpandedDeliveries(deliveriesOpen ? null : e.id)}
                      >
                        {deliveriesOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                      </Button>
                    </td>
                    {isEditing && editState ? (
                      <>
                        <td>
                          <input
                            type="url"
                            className="input input-bordered input-xs w-full"
                            value={editState.url}
                            onChange={(ev) => setEditState({ ...editState, url: ev.target.value })}
                            disabled={isBusy}
                            aria-label="Endpoint URL"
                          />
                        </td>
                        <td>
                          <select
                            className="select select-bordered select-xs"
                            value={editState.eventFilter}
                            onChange={(ev) =>
                              setEditState({ ...editState, eventFilter: ev.target.value, eventFilterDirty: true })
                            }
                            disabled={isBusy}
                            aria-label="Events"
                          >
                            {WEBHOOK_EVENT_OPTIONS.map((opt) => (
                              <option key={opt.value || "all"} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            className="checkbox checkbox-xs"
                            checked={editState.isActive}
                            onChange={(ev) => setEditState({ ...editState, isActive: ev.target.checked })}
                            disabled={isBusy}
                            aria-label="Active"
                          />
                        </td>
                        <td className="text-base-content/70 text-xs">{e.consecutiveFailures}</td>
                        <td className="text-base-content/70 text-xs">{formatDate(e.lastDeliveryAt)}</td>
                        <td>
                          <div className="flex gap-1">
                            <Button variant="primary" size="xs" disabled={isBusy} onClick={() => saveEdit(e.id)}>
                              {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : "Save"}
                            </Button>
                            <Button variant="ghost" size="xs" disabled={isBusy} onClick={cancelEdit}>
                              Cancel
                            </Button>
                          </div>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="max-w-xs truncate" title={e.url}>
                          <code className="text-xs">{e.url}</code>
                        </td>
                        <td className="text-xs">{eventFilterLabel(e.eventFilters)}</td>
                        <td>
                          <span className={`badge badge-sm ${e.isActive ? "badge-success" : "badge-ghost"}`}>
                            {e.isActive ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="text-base-content/70 text-xs">{e.consecutiveFailures}</td>
                        <td className="text-base-content/70 text-xs">{formatDate(e.lastDeliveryAt)}</td>
                        <td>
                          <div className="flex gap-1">
                            <Button variant="ghost" size="xs" disabled={isBusy} onClick={() => startEdit(e)}>
                              Edit
                            </Button>
                            <Button variant="ghost" size="xs" disabled={isBusy} onClick={() => handleRotate(e.id)}>
                              Rotate secret
                            </Button>
                            <Button variant="error" size="xs" disabled={isBusy} onClick={() => handleDelete(e.id)}>
                              Delete
                            </Button>
                          </div>
                        </td>
                      </>
                    )}
                  </tr>
                  {deliveriesOpen && (
                    <tr>
                      <td colSpan={7} className="bg-base-200/40">
                        <div className="p-2">
                          <h4 className="mb-2 font-semibold text-base-content/60 text-xs uppercase tracking-wide">
                            Recent deliveries
                          </h4>
                          <WebhookDeliveries endpointId={e.id} listAction={listDeliveriesAction} />
                        </div>
                      </td>
                    </tr>
                  )}
                </FragmentRow>
              );
            })}
          </tbody>
        </table>
      </div>

      {rotatedSecret && (
        <dialog
          open
          ref={dialogRef}
          aria-modal="true"
          aria-labelledby="webhook-rotate-modal-title"
          aria-describedby="webhook-rotate-modal-desc"
          className="modal modal-open"
        >
          <div className="modal-box">
            <h3 id="webhook-rotate-modal-title" className="font-bold text-lg">
              Save the new signing secret
            </h3>
            <p id="webhook-rotate-modal-desc" className="py-2 text-sm text-warning">
              This secret will not be shown again. Update your integration to verify deliveries with it.
            </p>
            <div className="my-3 flex items-center gap-2 rounded bg-base-200 p-3">
              <code className="flex-1 break-all text-xs">{rotatedSecret}</code>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(rotatedSecret);
                    setSecretCopied(true);
                    setTimeout(() => setSecretCopied(false), 1500);
                  } catch {
                    setError("Could not copy to clipboard. Select the secret manually and copy it.");
                  }
                }}
                aria-label={secretCopied ? "Copied" : "Copy"}
              >
                {secretCopied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
            <div className="modal-action">
              <Button variant="primary" ref={dismissButtonRef} onClick={dismissSecretModal}>
                I've saved it
              </Button>
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}

/** Groups a row + its expandable deliveries row under one key without an extra DOM node. */
function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
