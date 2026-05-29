"use client";

import { type FormEvent, useEffect, useState } from "react";

import { Button, Field, Input } from "@playaos/ui-kit";

import { WEBHOOK_EVENT_OPTIONS } from "./webhook-event-options";

export interface WebhookEndpoint {
  id: string;
  url: string;
  eventFilters: string[];
  isActive: boolean;
  consecutiveFailures: number;
  createdAt: string | null;
  lastDeliveryAt: string | null;
}

export interface WebhookDelivery {
  id: string;
  eventType: string;
  status: string;
  attempts: number;
  lastError: string | null;
  createdAt: string | null;
  deliveredAt: string | null;
}

type Ok = { success: true };
type Err = { success: false; error: string };

export interface WebhooksPanelActions {
  create: (input: {
    url: string;
    eventFilters: string[];
    isActive?: boolean;
  }) => Promise<{ success: true; secret: string } | Err>;
  update: (input: { id: string; url: string; eventFilters: string[]; isActive: boolean }) => Promise<Ok | Err>;
  rotate: (id: string) => Promise<{ success: true; secret: string } | Err>;
  remove: (id: string) => Promise<Ok | Err>;
  listDeliveries: (endpointId: string) => Promise<{ success: true; data: WebhookDelivery[] } | Err>;
}

interface WebhooksPanelProps {
  actions: WebhooksPanelActions;
  endpoints: WebhookEndpoint[];
  onChanged?: () => void;
}

const SELECTABLE_EVENTS = WEBHOOK_EVENT_OPTIONS.filter((o) => o.value !== "");

function toggle(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}

function eventFilterLabel(filters: string[]): string {
  return filters.length === 0 ? "All events" : filters.join(", ");
}

export function WebhooksPanel({ actions, endpoints, onChanged }: WebhooksPanelProps) {
  const [url, setUrl] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState("");
  const [editEvents, setEditEvents] = useState<string[]>([]);
  const [editActive, setEditActive] = useState(true);
  const [deliveriesFor, setDeliveriesFor] = useState<string | null>(null);

  function toggleEvent(value: string) {
    setSelectedEvents((prev) => toggle(prev, value));
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setRevealedSecret(null);
    setBusy(true);
    try {
      const result = await actions.create({ url, eventFilters: selectedEvents });
      if (result.success) {
        setRevealedSecret(result.secret);
        setUrl("");
        setSelectedEvents([]);
        onChanged?.();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function startEdit(ep: WebhookEndpoint) {
    setError(null);
    setEditingId(ep.id);
    setEditUrl(ep.url);
    setEditEvents(ep.eventFilters);
    setEditActive(ep.isActive);
  }

  function cancelEdit() {
    setEditingId(null);
  }

  async function handleUpdate(id: string) {
    setError(null);
    setRevealedSecret(null);
    setBusy(true);
    try {
      const result = await actions.update({ id, url: editUrl, eventFilters: editEvents, isActive: editActive });
      if (result.success) {
        setEditingId(null);
        onChanged?.();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRotate(id: string) {
    if (!window.confirm("Rotate this endpoint's signing secret? The current secret will stop working immediately."))
      return;
    setError(null);
    setRevealedSecret(null);
    setBusy(true);
    try {
      const result = await actions.rotate(id);
      if (result.success) {
        setRevealedSecret(result.secret);
        onChanged?.();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(id: string) {
    if (!window.confirm("Delete this webhook endpoint? This also removes its delivery history and cannot be undone."))
      return;
    setError(null);
    setBusy(true);
    try {
      const result = await actions.remove(id);
      if (result.success) {
        if (deliveriesFor === id) setDeliveriesFor(null);
        if (editingId === id) setEditingId(null);
        onChanged?.();
      } else {
        setError(result.error);
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function toggleDeliveries(id: string) {
    setDeliveriesFor((prev) => (prev === id ? null : id));
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="alert alert-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {revealedSecret && (
        <div className="alert alert-warning" role="alert">
          <div>
            <p className="font-medium">Signing secret (shown once)</p>
            <code className="break-all font-mono text-xs">{revealedSecret}</code>
            <p className="text-xs">Copy it now — it will not be shown again.</p>
          </div>
        </div>
      )}

      <form onSubmit={handleCreate} className="space-y-3">
        <Field htmlFor="wh-url" label="Endpoint URL">
          <Input
            id="wh-url"
            type="url"
            autoComplete="off"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/webhooks/playaos"
          />
        </Field>
        <fieldset className="fieldset">
          <legend className="fieldset-legend">Events</legend>
          <div className="flex flex-wrap gap-3">
            {SELECTABLE_EVENTS.map((opt) => (
              <label key={opt.value} className="label cursor-pointer gap-2">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={selectedEvents.includes(opt.value)}
                  onChange={() => toggleEvent(opt.value)}
                />
                <span className="label-text">{opt.label}</span>
              </label>
            ))}
          </div>
          <p className="text-base-content/60 text-xs">No selection = all events.</p>
        </fieldset>
        <Button variant="primary" size="sm" type="submit" disabled={busy || !url}>
          Add endpoint
        </Button>
      </form>

      {endpoints.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>URL</th>
                <th>Events</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {endpoints.map((ep) => {
                const isEditing = editingId === ep.id;
                const deliveriesOpen = deliveriesFor === ep.id;
                return (
                  <FragmentRow key={ep.id}>
                    <tr>
                      <td className="break-all font-mono text-xs">{ep.url}</td>
                      <td className="text-xs">{eventFilterLabel(ep.eventFilters)}</td>
                      <td>
                        <span className={`badge badge-sm ${ep.isActive ? "badge-success" : "badge-ghost"}`}>
                          {ep.isActive ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="flex flex-wrap gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          disabled={busy}
                          aria-expanded={isEditing}
                          onClick={() => (isEditing ? cancelEdit() : startEdit(ep))}
                        >
                          {isEditing ? "Close" : "Edit"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          disabled={busy}
                          aria-expanded={deliveriesOpen}
                          onClick={() => toggleDeliveries(ep.id)}
                        >
                          {deliveriesOpen ? "Hide deliveries" : "Deliveries"}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          type="button"
                          disabled={busy}
                          onClick={() => handleRotate(ep.id)}
                        >
                          Rotate secret
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          disabled={busy}
                          onClick={() => handleRemove(ep.id)}
                        >
                          Delete
                        </Button>
                      </td>
                    </tr>

                    {isEditing && (
                      <tr>
                        <td colSpan={4} className="bg-base-200/40">
                          <div className="space-y-3 p-2">
                            <Field htmlFor={`wh-edit-url-${ep.id}`} label="Endpoint URL">
                              <Input
                                id={`wh-edit-url-${ep.id}`}
                                type="url"
                                autoComplete="off"
                                value={editUrl}
                                onChange={(e) => setEditUrl(e.target.value)}
                              />
                            </Field>
                            <fieldset className="fieldset">
                              <legend className="fieldset-legend">Events</legend>
                              <div className="flex flex-wrap gap-3">
                                {SELECTABLE_EVENTS.map((opt) => (
                                  <label key={opt.value} className="label cursor-pointer gap-2">
                                    <input
                                      type="checkbox"
                                      className="checkbox checkbox-sm"
                                      checked={editEvents.includes(opt.value)}
                                      onChange={() => setEditEvents((prev) => toggle(prev, opt.value))}
                                    />
                                    <span className="label-text">{opt.label}</span>
                                  </label>
                                ))}
                              </div>
                              <p className="text-base-content/60 text-xs">No selection = all events.</p>
                            </fieldset>
                            <label className="label cursor-pointer justify-start gap-2">
                              <input
                                type="checkbox"
                                className="checkbox checkbox-sm"
                                checked={editActive}
                                onChange={(e) => setEditActive(e.target.checked)}
                              />
                              <span className="label-text">Active</span>
                            </label>
                            <div className="flex gap-2">
                              <Button
                                variant="primary"
                                size="sm"
                                type="button"
                                disabled={busy || !editUrl}
                                onClick={() => handleUpdate(ep.id)}
                              >
                                Save changes
                              </Button>
                              <Button variant="ghost" size="sm" type="button" disabled={busy} onClick={cancelEdit}>
                                Cancel
                              </Button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}

                    {deliveriesOpen && (
                      <tr>
                        <td colSpan={4} className="bg-base-200/40">
                          <div className="p-2">
                            <h4 className="mb-2 font-semibold text-base-content/60 text-xs uppercase tracking-wide">
                              Recent deliveries
                            </h4>
                            <DeliveriesList endpointId={ep.id} listDeliveries={actions.listDeliveries} />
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
      ) : (
        <p className="text-base-content/60 text-sm">No webhook endpoints configured.</p>
      )}
    </div>
  );
}

/** Groups an endpoint row with its expandable edit/deliveries rows under one key. */
function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString();
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "delivered":
      return "badge-success";
    case "failed":
      return "badge-error";
    case "circuit_broken":
      return "badge-warning";
    default:
      return "badge-ghost";
  }
}

function DeliveriesList({
  endpointId,
  listDeliveries,
}: {
  endpointId: string;
  listDeliveries: WebhooksPanelActions["listDeliveries"];
}) {
  const [deliveries, setDeliveries] = useState<WebhookDelivery[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    listDeliveries(endpointId)
      .then((result) => {
        if (cancelled) return;
        if (result.success) setDeliveries(result.data);
        else setError(result.error);
      })
      .catch(() => {
        if (!cancelled) setError("Failed to load deliveries.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [endpointId, listDeliveries]);

  if (loading) return <p className="text-base-content/60 text-sm">Loading recent deliveries…</p>;
  if (error)
    return (
      <div className="alert alert-error alert-sm" role="alert">
        <span>{error}</span>
      </div>
    );
  if (!deliveries || deliveries.length === 0) return <p className="text-base-content/60 text-sm">No deliveries yet.</p>;

  return (
    <div className="overflow-x-auto">
      <table className="table-sm table">
        <thead>
          <tr>
            <th>Event</th>
            <th>Status</th>
            <th>Attempts</th>
            <th>Last error</th>
            <th>Created</th>
            <th>Delivered</th>
          </tr>
        </thead>
        <tbody>
          {deliveries.map((d) => (
            <tr key={d.id}>
              <td className="font-mono text-xs">{d.eventType}</td>
              <td>
                <span className={`badge badge-sm ${statusBadgeClass(d.status)}`}>{d.status}</span>
              </td>
              <td className="text-xs">{d.attempts}</td>
              <td className="max-w-xs truncate text-base-content/70 text-xs" title={d.lastError ?? undefined}>
                {d.lastError ?? "—"}
              </td>
              <td className="text-base-content/70 text-xs">{formatDateTime(d.createdAt)}</td>
              <td className="text-base-content/70 text-xs">{formatDateTime(d.deliveredAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
