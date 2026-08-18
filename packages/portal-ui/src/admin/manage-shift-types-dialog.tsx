"use client";

import { useRef, useState } from "react";

import { Button } from "@playaos/ui-kit";
import { Pencil, Settings, Trash2 } from "lucide-react";

interface ShiftType {
  id: string;
  name: string;
  description?: string | null;
  duration_hours: number;
  service_id?: string | null;
}

interface CampServiceOption {
  id: string;
  slug: string;
  name: string;
  has_shifts?: boolean;
}

interface ManageShiftTypesDialogProps {
  shiftTypes: ShiftType[];
  campServices?: CampServiceOption[];
  onCreate: (formData: FormData) => Promise<{ error?: string; success?: boolean }>;
  onUpdate: (
    id: string,
    updates: {
      name?: string;
      description?: string;
      duration_hours?: number;
      service_id?: string | null;
    },
  ) => Promise<{ error?: string; success?: boolean }>;
  onDelete: (id: string) => Promise<{ error?: string; success?: boolean }>;
}

export function ManageShiftTypesDialog({
  shiftTypes,
  campServices = [],
  onCreate,
  onUpdate,
  onDelete,
}: ManageShiftTypesDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    name: string;
    description: string;
    duration_hours: number;
    service_id: string;
  }>({ name: "", description: "", duration_hours: 2, service_id: "" });
  const [saving, setSaving] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const linkableServices = campServices.filter((s) => s.has_shifts !== false);

  function openDialog() {
    setError(null);
    setEditingId(null);
    setShowAddForm(false);
    dialogRef.current?.showModal();
  }

  function startEditing(type: ShiftType) {
    setEditingId(type.id);
    setEditForm({
      name: type.name,
      description: type.description || "",
      duration_hours: type.duration_hours,
      service_id: type.service_id ?? "",
    });
    setError(null);
  }

  async function saveEdit() {
    if (!editingId) return;
    setSaving(true);
    setError(null);
    const result = await onUpdate(editingId, {
      name: editForm.name,
      description: editForm.description,
      duration_hours: editForm.duration_hours,
      service_id: editForm.service_id || null,
    });
    setSaving(false);
    if (result.error) {
      setError(result.error);
    } else {
      setEditingId(null);
    }
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Delete shift type "${name}"?`)) return;
    setSaving(true);
    setError(null);
    const result = await onDelete(id);
    setSaving(false);
    if (result.error) {
      setError(result.error);
    }
  }

  async function handleCreate(formData: FormData) {
    setSaving(true);
    setError(null);
    const result = await onCreate(formData);
    setSaving(false);
    if (result.error) {
      setError(result.error);
    } else {
      setShowAddForm(false);
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" className="gap-2" onClick={openDialog}>
        <Settings className="h-4 w-4" />
        Manage Types
      </Button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-lg">
          <h3 className="mb-4 font-bold text-lg">Shift Types</h3>

          {error && (
            <div className="alert alert-error mb-4 text-sm">
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-2">
            {shiftTypes.map((type) =>
              editingId === type.id ? (
                <div key={type.id} className="rounded-lg border border-primary/30 bg-base-200 p-3">
                  <div className="grid grid-cols-[1fr_80px] gap-2">
                    <label className="fieldset">
                      <span className="fieldset-legend text-xs">Name</span>
                      <input
                        className="input input-bordered input-sm w-full"
                        value={editForm.name}
                        onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                      />
                    </label>
                    <label className="fieldset">
                      <span className="fieldset-legend text-xs">Hours</span>
                      <input
                        type="number"
                        min="0.5"
                        step="0.5"
                        className="input input-bordered input-sm w-full"
                        value={editForm.duration_hours}
                        onChange={(e) => setEditForm({ ...editForm, duration_hours: parseFloat(e.target.value) })}
                      />
                    </label>
                  </div>
                  <label className="fieldset mt-2">
                    <span className="fieldset-legend text-xs">Description</span>
                    <input
                      className="input input-bordered input-sm w-full"
                      value={editForm.description}
                      onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                    />
                  </label>
                  {linkableServices.length > 0 && (
                    <label className="fieldset mt-2" htmlFor="edit-shift-service">
                      <span className="fieldset-legend text-xs">Service</span>
                      <select
                        id="edit-shift-service"
                        className="select select-bordered select-sm w-full"
                        value={editForm.service_id}
                        onChange={(e) => setEditForm({ ...editForm, service_id: e.target.value })}
                      >
                        <option value="">None</option>
                        {linkableServices.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="mt-2 flex justify-end gap-2">
                    <Button type="button" variant="ghost" size="xs" onClick={() => setEditingId(null)}>
                      Cancel
                    </Button>
                    <Button type="button" variant="primary" size="xs" onClick={saveEdit} disabled={saving}>
                      {saving ? "Saving..." : "Save"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div key={type.id} className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
                  <div>
                    <span className="font-medium">{type.name}</span>
                    <span className="ml-2 text-base-content/60 text-xs">{type.duration_hours}h</span>
                    {type.service_id && campServices.length > 0 && (
                      <span className="badge badge-outline badge-xs ml-2">
                        {campServices.find((s) => s.id === type.service_id)?.name ?? "Service"}
                      </span>
                    )}
                    {type.description && <p className="text-base-content/60 text-xs">{type.description}</p>}
                  </div>
                  <div className="flex gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="btn-square"
                      onClick={() => startEditing(type)}
                    >
                      <Pencil className="h-3 w-3" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="btn-square text-error"
                      onClick={() => handleDelete(type.id, type.name)}
                      disabled={saving}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ),
            )}
          </div>

          {showAddForm ? (
            <form action={handleCreate} className="mt-4 rounded-lg border border-base-300 border-dashed p-3">
              <div className="grid grid-cols-[1fr_80px] gap-2">
                <label className="fieldset">
                  <span className="fieldset-legend text-xs">Name</span>
                  <input name="name" className="input input-bordered input-sm w-full" required />
                </label>
                <label className="fieldset">
                  <span className="fieldset-legend text-xs">Hours</span>
                  <input
                    name="duration_hours"
                    type="number"
                    min="0.5"
                    step="0.5"
                    defaultValue="2"
                    className="input input-bordered input-sm w-full"
                    required
                  />
                </label>
              </div>
              <label className="fieldset mt-2">
                <span className="fieldset-legend text-xs">Description</span>
                <input name="description" className="input input-bordered input-sm w-full" />
              </label>
              {linkableServices.length > 0 && (
                <label className="fieldset mt-2" htmlFor="add-shift-service">
                  <span className="fieldset-legend text-xs">Service</span>
                  <select
                    id="add-shift-service"
                    name="service_id"
                    className="select select-bordered select-sm w-full"
                    defaultValue=""
                  >
                    <option value="">None</option>
                    {linkableServices.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="mt-2 flex justify-end gap-2">
                <Button type="button" variant="ghost" size="xs" onClick={() => setShowAddForm(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="xs" disabled={saving}>
                  {saving ? "Adding..." : "Add Type"}
                </Button>
              </div>
            </form>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4 w-full"
              onClick={() => setShowAddForm(true)}
            >
              + Add Shift Type
            </Button>
          )}

          <div className="modal-action">
            <form method="dialog">
              <Button type="submit">Done</Button>
            </form>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
