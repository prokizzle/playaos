"use client";

import { useState } from "react";

import type { CampService } from "@playa-os/portal-data/camp-services";
import { Calendar, CheckSquare, ClipboardList, Package, Pencil, Plus, Trash2 } from "lucide-react";

import type { CampServiceUpdate } from "./actions";

interface ManageCampServicesClientProps {
  services: CampService[];
  onCreate: (formData: FormData) => Promise<{ error?: string; success?: boolean }>;
  onUpdate: (id: string, updates: CampServiceUpdate) => Promise<{ error?: string; success?: boolean }>;
  onDelete: (id: string) => Promise<{ error?: string; success?: boolean }>;
}

export function ManageCampServicesClient({ services, onCreate, onUpdate, onDelete }: ManageCampServicesClientProps) {
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState<{
    name: string;
    description: string;
    sort_order: number;
    nav_label: string;
    is_active: boolean;
    has_shifts: boolean;
    has_inventory: boolean;
    has_planning: boolean;
    has_tasks: boolean;
  }>({
    name: "",
    description: "",
    sort_order: 0,
    nav_label: "",
    is_active: true,
    has_shifts: false,
    has_inventory: false,
    has_planning: false,
    has_tasks: false,
  });

  function startEdit(s: CampService) {
    setEditingId(s.id);
    setEditForm({
      name: s.name,
      description: s.description || "",
      sort_order: s.sort_order,
      nav_label: s.nav_label || "",
      is_active: s.is_active,
      has_shifts: s.has_shifts,
      has_inventory: s.has_inventory,
      has_planning: s.has_planning,
      has_tasks: s.has_tasks,
    });
    setError(null);
  }

  async function saveEdit() {
    if (!editingId) return;
    setSaving(true);
    setError(null);
    const result = await onUpdate(editingId, {
      name: editForm.name,
      description: editForm.description || null,
      sort_order: editForm.sort_order,
      nav_label: editForm.nav_label || null,
      is_active: editForm.is_active,
      has_shifts: editForm.has_shifts,
      has_inventory: editForm.has_inventory,
      has_planning: editForm.has_planning,
      has_tasks: editForm.has_tasks,
    });
    setSaving(false);
    if (result.error) setError(result.error);
    else setEditingId(null);
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Remove service "${name}"? Shift types, inventory, and tasks linked to it will be unlinked.`)) return;
    setSaving(true);
    setError(null);
    const result = await onDelete(id);
    setSaving(false);
    if (result.error) setError(result.error);
  }

  async function handleCreate(formData: FormData) {
    setSaving(true);
    setError(null);
    const result = await onCreate(formData);
    setSaving(false);
    if (result.error) setError(result.error);
    else setShowAdd(false);
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-3">
        {services.map((s) =>
          editingId === s.id ? (
            <div key={s.id} className="card border border-primary/30 bg-base-200">
              <div className="card-body gap-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="form-control">
                    <span className="label-text">Name</span>
                    <input
                      type="text"
                      className="input input-bordered input-sm bg-base-200"
                      value={editForm.name}
                      onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                    />
                  </label>
                  <label className="form-control">
                    <span className="label-text">Nav label (optional)</span>
                    <input
                      type="text"
                      className="input input-bordered input-sm bg-base-200"
                      placeholder="e.g. Kitchen"
                      value={editForm.nav_label}
                      onChange={(e) => setEditForm((f) => ({ ...f, nav_label: e.target.value }))}
                    />
                  </label>
                </div>
                <label className="form-control">
                  <span className="label-text">Description</span>
                  <input
                    type="text"
                    className="input input-bordered input-sm bg-base-200"
                    value={editForm.description}
                    onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                  />
                </label>
                <label className="form-control">
                  <span className="label-text">Sort order</span>
                  <input
                    type="number"
                    className="input input-bordered input-sm w-24 bg-base-200"
                    value={editForm.sort_order}
                    onChange={(e) => setEditForm((f) => ({ ...f, sort_order: parseInt(e.target.value, 10) || 0 }))}
                  />
                </label>
                <div className="flex flex-wrap gap-4">
                  <label className="label cursor-pointer gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm"
                      checked={editForm.is_active}
                      onChange={(e) => setEditForm((f) => ({ ...f, is_active: e.target.checked }))}
                    />
                    <span className="label-text">Active</span>
                  </label>
                  <label className="label cursor-pointer gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm"
                      checked={editForm.has_shifts}
                      onChange={(e) => setEditForm((f) => ({ ...f, has_shifts: e.target.checked }))}
                    />
                    <span className="label-text">Shifts</span>
                  </label>
                  <label className="label cursor-pointer gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm"
                      checked={editForm.has_inventory}
                      onChange={(e) => setEditForm((f) => ({ ...f, has_inventory: e.target.checked }))}
                    />
                    <span className="label-text">Inventory</span>
                  </label>
                  <label className="label cursor-pointer gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm"
                      checked={editForm.has_planning}
                      onChange={(e) => setEditForm((f) => ({ ...f, has_planning: e.target.checked }))}
                    />
                    <span className="label-text">Planning</span>
                  </label>
                  <label className="label cursor-pointer gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm"
                      checked={editForm.has_tasks}
                      onChange={(e) => setEditForm((f) => ({ ...f, has_tasks: e.target.checked }))}
                    />
                    <span className="label-text">Tasks</span>
                  </label>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingId(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={saveEdit} disabled={saving}>
                    {saving ? "Saving..." : "Save"}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div key={s.id} className="card bg-base-100 shadow">
              <div className="card-body flex-row flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{s.name}</span>
                    {!s.is_active && <span className="badge badge-ghost badge-sm">Inactive</span>}
                    {s.nav_label && <span className="text-base-content/60 text-sm">({s.nav_label})</span>}
                  </div>
                  <p className="text-base-content/60 text-xs">slug: {s.slug}</p>
                  {s.description && <p className="mt-0.5 text-base-content/60 text-sm">{s.description}</p>}
                  <div className="mt-1 flex flex-wrap gap-1">
                    {s.has_shifts && (
                      <span className="badge badge-ghost badge-sm gap-0.5">
                        <Calendar className="h-3 w-3" />
                        Shifts
                      </span>
                    )}
                    {s.has_inventory && (
                      <span className="badge badge-ghost badge-sm gap-0.5">
                        <Package className="h-3 w-3" />
                        Inventory
                      </span>
                    )}
                    {s.has_planning && (
                      <span className="badge badge-ghost badge-sm gap-0.5">
                        <ClipboardList className="h-3 w-3" />
                        Planning
                      </span>
                    )}
                    {s.has_tasks && (
                      <span className="badge badge-ghost badge-sm gap-0.5">
                        <CheckSquare className="h-3 w-3" />
                        Tasks
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-square"
                    onClick={() => startEdit(s)}
                    aria-label="Edit"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-square text-error"
                    onClick={() => handleDelete(s.id, s.name)}
                    disabled={saving}
                    aria-label="Delete"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ),
        )}
      </div>

      {showAdd ? (
        <form action={handleCreate} className="card border border-base-300 border-dashed bg-base-200/50">
          <div className="card-body gap-3">
            <h3 className="font-semibold">Add service</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="form-control">
                <span className="label-text">Name *</span>
                <input name="name" type="text" className="input input-bordered input-sm bg-base-200" required />
              </label>
              <label className="form-control">
                <span className="label-text">Slug (optional, auto from name)</span>
                <input
                  name="slug"
                  type="text"
                  className="input input-bordered input-sm bg-base-200"
                  placeholder="e.g. kitchen"
                />
              </label>
            </div>
            <label className="form-control">
              <span className="label-text">Description</span>
              <input name="description" type="text" className="input input-bordered input-sm bg-base-200" />
            </label>
            <label className="form-control">
              <span className="label-text">Sort order</span>
              <input
                name="sort_order"
                type="number"
                defaultValue="0"
                className="input input-bordered input-sm w-24 bg-base-200"
              />
            </label>
            <label className="form-control">
              <span className="label-text">Nav label (optional)</span>
              <input
                name="nav_label"
                type="text"
                className="input input-bordered input-sm bg-base-200"
                placeholder="e.g. Kitchen"
              />
            </label>
            <div className="flex flex-wrap gap-4">
              <label className="label cursor-pointer gap-2">
                <input name="has_shifts" type="checkbox" className="checkbox checkbox-sm" />
                <span className="label-text">Shifts</span>
              </label>
              <label className="label cursor-pointer gap-2">
                <input name="has_inventory" type="checkbox" className="checkbox checkbox-sm" />
                <span className="label-text">Inventory</span>
              </label>
              <label className="label cursor-pointer gap-2">
                <input name="has_planning" type="checkbox" className="checkbox checkbox-sm" />
                <span className="label-text">Planning</span>
              </label>
              <label className="label cursor-pointer gap-2">
                <input name="has_tasks" type="checkbox" className="checkbox checkbox-sm" />
                <span className="label-text">Tasks</span>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAdd(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                {saving ? "Adding..." : "Add service"}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <button type="button" className="btn btn-outline btn-sm gap-2" onClick={() => setShowAdd(true)}>
          <Plus className="h-4 w-4" />
          Add service
        </button>
      )}
    </div>
  );
}
