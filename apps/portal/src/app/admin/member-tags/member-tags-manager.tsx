"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Pencil, Plus, Trash2, X } from "lucide-react";

import type { TagColor } from "./tag-colors";

interface Tag {
  id: string;
  name: string;
  description: string | null;
  color: TagColor;
  memberCount: number;
}

interface MemberTag {
  id: string;
  name: string;
  color: TagColor;
}

interface Member {
  id: string;
  name: string | null;
  email: string;
  status: string | null;
  tags: MemberTag[];
}

interface MemberTagsManagerProps {
  tags: Tag[];
  members: Member[];
  tagColors: readonly TagColor[];
  actions: {
    createTag: (formData: FormData) => Promise<Result<void>>;
    updateTag: (tagId: string, formData: FormData) => Promise<Result<void>>;
    deleteTag: (tagId: string) => Promise<Result<void>>;
    assignTag: (userId: string, tagId: string) => Promise<Result<void>>;
    removeTag: (userId: string, tagId: string) => Promise<Result<void>>;
  };
}

export function MemberTagsManager({ tags, members, tagColors, actions }: MemberTagsManagerProps) {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const filteredMembers = members.filter(
    (m) =>
      (m.name ?? "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.email.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  async function handleCreateTag(formData: FormData) {
    setLoading("create");
    setError(null);
    const result = await actions.createTag(formData);
    if (result.success) setShowCreateForm(false);
    else setError(result.error);
    setLoading(null);
  }

  async function handleUpdateTag(tagId: string, formData: FormData) {
    setLoading(tagId);
    setError(null);
    const result = await actions.updateTag(tagId, formData);
    if (result.success) setEditingTagId(null);
    else setError(result.error);
    setLoading(null);
  }

  async function handleDeleteTag(tagId: string) {
    if (!confirm("Delete this tag? It will be removed from all members.")) return;
    setLoading(tagId);
    setError(null);
    const result = await actions.deleteTag(tagId);
    if (!result.success) setError(result.error);
    setLoading(null);
  }

  async function handleAssignTag(userId: string, tagId: string) {
    setLoading(`assign-${userId}-${tagId}`);
    setError(null);
    const result = await actions.assignTag(userId, tagId);
    if (!result.success) setError(result.error);
    setLoading(null);
  }

  async function handleRemoveTag(userId: string, tagId: string) {
    setLoading(`remove-${userId}-${tagId}`);
    setError(null);
    const result = await actions.removeTag(userId, tagId);
    if (!result.success) setError(result.error);
    setLoading(null);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {/* Tags Panel */}
      <div className="lg:col-span-1">
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center justify-between">
              <h2 className="card-title">Tags</h2>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowCreateForm(true)}
                disabled={showCreateForm}
              >
                <Plus className="h-4 w-4" />
                New
              </button>
            </div>

            {error && (
              <div role="alert" className="alert alert-error alert-sm">
                <span>{error}</span>
              </div>
            )}

            {showCreateForm && (
              <form action={handleCreateTag} className="space-y-3 rounded-lg border border-base-300 p-3">
                <fieldset className="fieldset">
                  <label className="fieldset-legend text-sm" htmlFor="new-tag-name">
                    Name
                  </label>
                  <input
                    id="new-tag-name"
                    name="name"
                    required
                    className="input input-bordered input-sm w-full bg-base-200"
                    placeholder="Tag name"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend text-sm" htmlFor="new-tag-description">
                    Description
                  </label>
                  <input
                    id="new-tag-description"
                    name="description"
                    className="input input-bordered input-sm w-full bg-base-200"
                    placeholder="Optional description"
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend text-sm" htmlFor="new-tag-color">
                    Color
                  </label>
                  <select
                    id="new-tag-color"
                    name="color"
                    className="select select-bordered select-sm w-full bg-base-200"
                  >
                    {tagColors.map((color) => (
                      <option key={color} value={color}>
                        {color.charAt(0).toUpperCase() + color.slice(1)}
                      </option>
                    ))}
                  </select>
                </fieldset>
                <div className="flex gap-2">
                  <button type="submit" className="btn btn-primary btn-sm" disabled={loading === "create"}>
                    {loading === "create" ? "Creating..." : "Create"}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowCreateForm(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2">
              {tags.map((tag) =>
                editingTagId === tag.id ? (
                  <form
                    key={tag.id}
                    action={(formData) => handleUpdateTag(tag.id, formData)}
                    className="space-y-2 rounded-lg border border-base-300 p-2"
                  >
                    <input
                      name="name"
                      defaultValue={tag.name}
                      required
                      aria-label={`Edit tag name (currently ${tag.name})`}
                      className="input input-bordered input-sm w-full bg-base-200"
                    />
                    <input
                      name="description"
                      defaultValue={tag.description ?? ""}
                      aria-label="Edit tag description"
                      className="input input-bordered input-sm w-full bg-base-200"
                      placeholder="Description"
                    />
                    <select
                      name="color"
                      defaultValue={tag.color}
                      aria-label="Edit tag color"
                      className="select select-bordered select-sm w-full bg-base-200"
                    >
                      {tagColors.map((color) => (
                        <option key={color} value={color}>
                          {color.charAt(0).toUpperCase() + color.slice(1)}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-1">
                      <button type="submit" className="btn btn-primary btn-xs" disabled={loading === tag.id}>
                        Save
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => setEditingTagId(null)}
                        aria-label="Cancel editing"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </form>
                ) : (
                  <div key={tag.id} className="flex items-center justify-between rounded-lg bg-base-200 p-2">
                    <div>
                      <span className={`badge badge-${tag.color}`}>{tag.name}</span>
                      <span className="ml-2 text-base-content/60 text-xs">{tag.memberCount} members</span>
                      {tag.description && <p className="mt-1 text-base-content/60 text-xs">{tag.description}</p>}
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => setEditingTagId(tag.id)}
                        aria-label={`Edit tag ${tag.name}`}
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs text-error"
                        onClick={() => handleDeleteTag(tag.id)}
                        disabled={loading === tag.id}
                        aria-label={`Delete tag ${tag.name}`}
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ),
              )}
              {tags.length === 0 && <p className="text-center text-base-content/60 text-sm">No tags created yet</p>}
            </div>
          </div>
        </div>
      </div>

      {/* Members Panel */}
      <div className="lg:col-span-2">
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body">
            <div className="flex items-center justify-between">
              <h2 className="card-title">Members</h2>
              <input
                type="text"
                placeholder="Search members..."
                aria-label="Search members"
                className="input input-bordered input-sm w-64 bg-base-200"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Tags</th>
                    <th>Add Tag</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMembers.map((member) => {
                    const memberTagIds = member.tags.map((t) => t.id);
                    const availableTags = tags.filter((t) => !memberTagIds.includes(t.id));

                    return (
                      <tr key={member.id}>
                        <td>
                          <div>
                            <p className="font-medium">{member.name}</p>
                            <p className="text-base-content/60 text-xs">{member.email}</p>
                          </div>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {member.tags.map((tag) => (
                              <span key={tag.id} className={`badge badge-${tag.color} gap-1`}>
                                {tag.name}
                                <button
                                  type="button"
                                  className="hover:text-error"
                                  onClick={() => handleRemoveTag(member.id, tag.id)}
                                  disabled={loading === `remove-${member.id}-${tag.id}`}
                                  aria-label={`Remove ${tag.name} tag from ${member.name ?? member.email}`}
                                >
                                  <X className="h-3 w-3" aria-hidden="true" />
                                </button>
                              </span>
                            ))}
                            {member.tags.length === 0 && <span className="text-base-content/40 text-xs">No tags</span>}
                          </div>
                        </td>
                        <td>
                          {availableTags.length > 0 ? (
                            <select
                              aria-label={`Add tag to ${member.name ?? member.email}`}
                              className="select select-bordered select-xs w-32 bg-base-200"
                              onChange={(e) => {
                                if (e.target.value) {
                                  handleAssignTag(member.id, e.target.value);
                                  e.target.value = "";
                                }
                              }}
                              disabled={loading?.startsWith(`assign-${member.id}`)}
                            >
                              <option value="">Add tag...</option>
                              {availableTags.map((tag) => (
                                <option key={tag.id} value={tag.id}>
                                  {tag.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-base-content/40 text-xs">All tags assigned</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
