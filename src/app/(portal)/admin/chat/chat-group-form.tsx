"use client";

import { useRef, useState } from "react";

import { Edit, Plus } from "lucide-react";

import { createChatGroup, updateChatGroup } from "./actions";

interface ChatGroup {
  id: string;
  platform: string;
  name: string;
  description: string | null;
  invite_link: string;
  role_required: string | null;
  requires_build_crew: boolean | null;
  requires_attending: boolean | null;
  is_active: boolean | null;
  display_order: number | null;
}

interface ChatGroupFormProps {
  editGroup?: ChatGroup;
}

export function ChatGroupForm({ editGroup }: ChatGroupFormProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const data = {
      platform: formData.get("platform") as string,
      name: formData.get("name") as string,
      description: formData.get("description") as string,
      invite_link: formData.get("invite_link") as string,
      role_required: formData.get("role_required") as string,
      requires_build_crew: formData.get("requires_build_crew") === "on",
      requires_attending: formData.get("requires_attending") === "on",
      is_active: formData.get("is_active") === "on",
      display_order: parseInt(formData.get("display_order") as string, 10) || 0,
    };

    const result = editGroup ? await updateChatGroup(editGroup.id, data) : await createChatGroup(data);

    setLoading(false);

    if (result.error) {
      setError(result.error);
    } else {
      dialogRef.current?.close();
    }
  }

  return (
    <>
      {editGroup ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => dialogRef.current?.showModal()}>
          <Edit className="h-4 w-4" />
        </button>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => dialogRef.current?.showModal()}>
          <Plus className="mr-2 h-4 w-4" />
          Add Group
        </button>
      )}

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box">
          <h3 className="font-bold text-lg">{editGroup ? "Edit Chat Group" : "Add Chat Group"}</h3>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="platform">
                  Platform
                </label>
                <select
                  name="platform"
                  defaultValue={editGroup?.platform || "whatsapp"}
                  className="select select-bordered w-full"
                >
                  <option value="whatsapp">WhatsApp</option>
                  <option value="telegram">Telegram</option>
                  <option value="discord">Discord</option>
                  <option value="signal">Signal</option>
                </select>
              </fieldset>

              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="display_order">
                  Display Order
                </label>
                <input
                  id="display_order"
                  name="display_order"
                  type="number"
                  defaultValue={editGroup?.display_order ?? 0}
                  className="input input-bordered w-full"
                />
              </fieldset>
            </div>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="name">
                Name
              </label>
              <input
                id="name"
                name="name"
                defaultValue={editGroup?.name || ""}
                required
                className="input input-bordered w-full"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="description">
                Description
              </label>
              <textarea
                id="description"
                name="description"
                defaultValue={editGroup?.description || ""}
                rows={2}
                className="textarea textarea-bordered w-full"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="invite_link">
                Invite Link
              </label>
              <input
                id="invite_link"
                name="invite_link"
                type="url"
                defaultValue={editGroup?.invite_link || ""}
                placeholder="https://chat.whatsapp.com/..."
                required
                className="input input-bordered w-full"
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="role_required">
                Role Required
              </label>
              <select
                name="role_required"
                defaultValue={editGroup?.role_required || "member"}
                className="select select-bordered w-full"
              >
                <option value="member">Member (Active)</option>
                <option value="admin">Admin Only</option>
              </select>
            </fieldset>

            <div className="space-y-3">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  id="requires_build_crew"
                  name="requires_build_crew"
                  defaultChecked={editGroup?.requires_build_crew ?? false}
                  className="checkbox"
                />
                <span className="label-text">Requires Build Crew</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  id="requires_attending"
                  name="requires_attending"
                  defaultChecked={editGroup?.requires_attending ?? false}
                  className="checkbox"
                />
                <span className="label-text">Requires Attending This Year</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  id="is_active"
                  name="is_active"
                  defaultChecked={editGroup?.is_active ?? true}
                  className="checkbox"
                />
                <span className="label-text">Active</span>
              </label>
            </div>

            {error && <div className="text-error text-sm">{error}</div>}

            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-outline" onClick={() => dialogRef.current?.close()}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={loading}>
                {loading ? "Saving..." : editGroup ? "Update" : "Create"}
              </button>
            </div>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
