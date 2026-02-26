"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Search, X } from "lucide-react";

import type { BroadcastMember, BroadcastTag, FilterCriteria } from "@/app/(portal)/admin/email/actions";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import type { SegmentCounts, SegmentKey } from "@/types/segments";
import { SEGMENT_LABELS } from "@/types/segments";

export interface BroadcastComposerActions {
  getFilteredRecipients: (filter: FilterCriteria) => Promise<{ id: string; email: string; name: string | null }[]>;
  sendBroadcast: (formData: FormData) => Promise<{ sent?: number; failed?: number; error?: string }>;
  getSegmentCounts: () => Promise<Result<SegmentCounts>>;
  sendSegmentBroadcast: (formData: FormData) => Promise<{ error?: string; success?: boolean }>;
  getAvailableTags: () => Promise<BroadcastTag[]>;
  searchMembers: (query: string) => Promise<BroadcastMember[]>;
}

interface BroadcastComposerProps {
  actions: BroadcastComposerActions;
}

type Recipient = { id: string; email: string; name: string | null };
type SendMode = "filter" | "segment" | "tags" | "members";

const ROLE_OPTIONS = [
  { value: "admin", label: "Admins" },
  { value: "member", label: "Members" },
  { value: "applicant", label: "Applicants" },
] as const;

export function BroadcastComposer({ actions }: BroadcastComposerProps) {
  const [loading, setLoading] = useState(false);
  const [recipients, setRecipients] = useState<Recipient[] | null>(null);
  const [result, setResult] = useState<{ sent?: number; failed?: number; error?: string; success?: boolean } | null>(
    null,
  );
  const [body, setBody] = useState("");
  const _bodyInputRef = useRef<HTMLInputElement>(null);

  const [sendMode, setSendMode] = useState<SendMode>("segment");
  const [selectedSegment, setSelectedSegment] = useState<SegmentKey | null>(null);
  const [segmentCounts, setSegmentCounts] = useState<SegmentCounts | null>(null);
  const [segmentCountsLoading, setSegmentCountsLoading] = useState(false);

  // Custom filter state
  const [filter, setFilter] = useState<FilterCriteria>({
    status: ["active"],
    isAttending: true,
  });

  // Tag selection state
  const [availableTags, setAvailableTags] = useState<BroadcastTag[] | null>(null);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [tagsLoading, setTagsLoading] = useState(false);

  // Individual member selection state
  const [memberSearch, setMemberSearch] = useState("");
  const [memberSearchResults, setMemberSearchResults] = useState<BroadcastMember[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<BroadcastMember[]>([]);
  const [memberSearchLoading, setMemberSearchLoading] = useState(false);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load segments when tab switches
  useEffect(() => {
    if (sendMode === "segment" && !segmentCounts) {
      setSegmentCountsLoading(true);
      actions
        .getSegmentCounts()
        .then((res) => {
          if (res.success) setSegmentCounts(res.data);
        })
        .catch((err) => logError(err, { action: "broadcast.getSegmentCounts" }))
        .finally(() => setSegmentCountsLoading(false));
    }
  }, [sendMode, segmentCounts, actions]);

  // Load tags when tab switches
  useEffect(() => {
    if (sendMode === "tags" && !availableTags) {
      setTagsLoading(true);
      actions
        .getAvailableTags()
        .then(setAvailableTags)
        .catch((err) => logError(err, { action: "broadcast.getAvailableTags" }))
        .finally(() => setTagsLoading(false));
    }
  }, [sendMode, availableTags, actions]);

  // Debounced member search
  const handleMemberSearch = useCallback(
    (query: string) => {
      setMemberSearch(query);
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = setTimeout(async () => {
        if (!query.trim() && selectedMembers.length === 0) {
          setMemberSearchResults([]);
          return;
        }
        setMemberSearchLoading(true);
        try {
          const results = await actions.searchMembers(query);
          // Filter out already-selected members
          const selectedIds = new Set(selectedMembers.map((m) => m.id));
          setMemberSearchResults(results.filter((r) => !selectedIds.has(r.id)));
        } finally {
          setMemberSearchLoading(false);
        }
      }, 300);
    },
    [actions, selectedMembers],
  );

  // Clear recipients when switching modes or changing selections
  function resetRecipients() {
    setRecipients(null);
  }

  async function handlePreview() {
    try {
      let criteria: FilterCriteria;

      switch (sendMode) {
        case "tags":
          criteria = { tagIds: selectedTagIds };
          break;
        case "members":
          criteria = { memberIds: selectedMembers.map((m) => m.id) };
          break;
        default:
          criteria = filter;
          break;
      }

      const data = await actions.getFilteredRecipients(criteria);
      setRecipients(data);
    } catch (err) {
      logError(err, { action: "broadcast.previewRecipients" });
      setResult({ error: "Failed to load recipients. Please try again." });
      setRecipients(null);
    }
  }

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    setResult(null);

    if (sendMode === "segment") {
      if (!selectedSegment) {
        setResult({ error: "Select a segment first" });
        setLoading(false);
        return;
      }

      const count = segmentCounts?.[selectedSegment];
      const countLabel = count != null ? ` (${count} members)` : "";
      if (!confirm(`Send this email to the "${SEGMENT_LABELS[selectedSegment]}" segment${countLabel}?`)) {
        setLoading(false);
        return;
      }

      formData.set("body", body);
      formData.set("segmentKey", selectedSegment);
      const res = await actions.sendSegmentBroadcast(formData);
      setLoading(false);
      setResult(res);
    } else {
      if (!confirm(`Send this email to ${recipients?.length ?? 0} recipients?`)) {
        setLoading(false);
        return;
      }

      let criteria: FilterCriteria;
      switch (sendMode) {
        case "tags":
          criteria = { tagIds: selectedTagIds };
          break;
        case "members":
          criteria = { memberIds: selectedMembers.map((m) => m.id) };
          break;
        default:
          criteria = filter;
          break;
      }

      formData.set("filter", JSON.stringify(criteria));
      formData.set("body", body);
      const res = await actions.sendBroadcast(formData);
      setLoading(false);
      setResult(res);
    }
  }

  const canSubmitFilter = !loading && (recipients?.length ?? 0) > 0;
  const canSubmitSegment = !loading && selectedSegment !== null;

  return (
    <div className="grid gap-6 md:grid-cols-3">
      <div className="md:col-span-2">
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Compose Broadcast</h2>

            <form action={handleSubmit} className="space-y-4">
              <fieldset className="fieldset">
                <label htmlFor="subject" className="fieldset-legend">
                  Subject
                </label>
                <input id="subject" name="subject" className="input input-bordered w-full" required />
              </fieldset>

              <fieldset className="fieldset">
                <label htmlFor="body" className="fieldset-legend">
                  Message
                </label>
                <textarea
                  id="body"
                  className="textarea textarea-bordered min-h-[200px] w-full"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write your message here. Use {{first_name}} to personalize."
                />
                <p className="text-base-content/60 text-xs">
                  Available variables: {"{{first_name}}"}, {"{{dues_owed}}"}
                </p>
              </fieldset>

              {result?.error && <div className="rounded bg-error/10 p-3 text-error">{result.error}</div>}

              {result?.sent !== undefined && (
                <div className="rounded bg-green-50 p-3 text-green-800">
                  Sent {result.sent} emails successfully
                  {result.failed ? `, ${result.failed} failed` : ""}.
                </div>
              )}

              {result?.success === true && sendMode === "segment" && (
                <div className="rounded bg-green-50 p-3 text-green-800">Broadcast sent successfully.</div>
              )}

              <div className="flex gap-2">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={
                    sendMode === "filter" || sendMode === "tags" || sendMode === "members"
                      ? !canSubmitFilter
                      : !canSubmitSegment
                  }
                >
                  {loading
                    ? "Sending..."
                    : sendMode === "segment"
                      ? `Send to ${(selectedSegment && SEGMENT_LABELS[selectedSegment]) ?? "segment"}`
                      : `Send to ${recipients?.length ?? "?"} recipients`}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <div>
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">Recipients</h2>

            <div role="tablist" className="tabs tabs-bordered">
              <button
                type="button"
                role="tab"
                className={`tab text-xs ${sendMode === "segment" ? "tab-active" : ""}`}
                onClick={() => {
                  setSendMode("segment");
                  resetRecipients();
                }}
              >
                Segment
              </button>
              <button
                type="button"
                role="tab"
                className={`tab text-xs ${sendMode === "filter" ? "tab-active" : ""}`}
                onClick={() => {
                  setSendMode("filter");
                  resetRecipients();
                }}
              >
                Filter
              </button>
              <button
                type="button"
                role="tab"
                className={`tab text-xs ${sendMode === "tags" ? "tab-active" : ""}`}
                onClick={() => {
                  setSendMode("tags");
                  resetRecipients();
                }}
              >
                Tags
              </button>
              <button
                type="button"
                role="tab"
                className={`tab text-xs ${sendMode === "members" ? "tab-active" : ""}`}
                onClick={() => {
                  setSendMode("members");
                  resetRecipients();
                }}
              >
                Members
              </button>
            </div>

            {/* Custom Filter Tab */}
            {sendMode === "filter" && (
              <>
                <div className="space-y-3 pt-2">
                  {/* Quick preset: Admins Only */}
                  <button
                    type="button"
                    className="btn btn-outline btn-xs w-full"
                    onClick={() => {
                      setFilter({ roles: ["admin", "super_admin"], status: undefined });
                      resetRecipients();
                    }}
                  >
                    Admins Only
                  </button>

                  <div className="divider my-1 text-xs before:bg-base-300 after:bg-base-300">Status</div>

                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="active"
                      className="checkbox checkbox-sm"
                      checked={filter.status?.includes("active")}
                      onChange={(e) => {
                        setFilter((f) => ({
                          ...f,
                          status: e.target.checked
                            ? [...(f.status || []), "active"]
                            : f.status?.filter((s) => s !== "active"),
                        }));
                        resetRecipients();
                      }}
                    />
                    <label htmlFor="active" className="text-sm">
                      Active members
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="approved"
                      className="checkbox checkbox-sm"
                      checked={filter.status?.includes("approved")}
                      onChange={(e) => {
                        setFilter((f) => ({
                          ...f,
                          status: e.target.checked
                            ? [...(f.status || []), "approved"]
                            : f.status?.filter((s) => s !== "approved"),
                        }));
                        resetRecipients();
                      }}
                    />
                    <label htmlFor="approved" className="text-sm">
                      Approved (pending payment)
                    </label>
                  </div>

                  <div className="divider my-1 text-xs before:bg-base-300 after:bg-base-300">Role</div>

                  {ROLE_OPTIONS.map((role) => (
                    <div key={role.value} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id={`role-${role.value}`}
                        className="checkbox checkbox-sm"
                        checked={filter.roles?.includes(role.value) ?? false}
                        onChange={(e) => {
                          setFilter((f) => {
                            const current = f.roles || [];
                            return {
                              ...f,
                              roles: e.target.checked
                                ? [...current, role.value]
                                : current.filter((r) => r !== role.value),
                            };
                          });
                          resetRecipients();
                        }}
                      />
                      <label htmlFor={`role-${role.value}`} className="text-sm">
                        {role.label}
                      </label>
                    </div>
                  ))}

                  <div className="divider my-1 text-xs before:bg-base-300 after:bg-base-300">Other</div>

                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="attending"
                      className="checkbox checkbox-sm"
                      checked={filter.isAttending === true}
                      onChange={(e) => {
                        setFilter((f) => ({
                          ...f,
                          isAttending: e.target.checked ? true : undefined,
                        }));
                        resetRecipients();
                      }}
                    />
                    <label htmlFor="attending" className="text-sm">
                      Attending this year
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="buildweek"
                      className="checkbox checkbox-sm"
                      checked={filter.isBuildWeek === true}
                      onChange={(e) => {
                        setFilter((f) => ({
                          ...f,
                          isBuildWeek: e.target.checked ? true : undefined,
                        }));
                        resetRecipients();
                      }}
                    />
                    <label htmlFor="buildweek" className="text-sm">
                      Build week only
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="unpaid"
                      className="checkbox checkbox-sm"
                      checked={filter.paymentStatus?.includes("unpaid")}
                      onChange={(e) => {
                        setFilter((f) => ({
                          ...f,
                          paymentStatus: e.target.checked
                            ? [...(f.paymentStatus || []), "unpaid", "partial"]
                            : undefined,
                        }));
                        resetRecipients();
                      }}
                    />
                    <label htmlFor="unpaid" className="text-sm">
                      Unpaid/partial only
                    </label>
                  </div>
                </div>

                <button type="button" className="btn btn-outline mt-4 w-full" onClick={handlePreview}>
                  Preview Recipients
                </button>
              </>
            )}

            {/* Tags Tab */}
            {sendMode === "tags" && (
              <div className="space-y-3 pt-2">
                {tagsLoading ? (
                  <p className="text-base-content/60 text-sm">Loading tags...</p>
                ) : availableTags?.length === 0 ? (
                  <p className="text-base-content/60 text-sm">No tags created yet.</p>
                ) : (
                  availableTags?.map((tag) => (
                    <label key={tag.id} className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm"
                        checked={selectedTagIds.includes(tag.id)}
                        onChange={(e) => {
                          setSelectedTagIds((ids) =>
                            e.target.checked ? [...ids, tag.id] : ids.filter((id) => id !== tag.id),
                          );
                          resetRecipients();
                        }}
                      />
                      <span className={`badge badge-${tag.color} badge-sm`}>{tag.name}</span>
                      <span className="ml-auto text-base-content/60 text-xs">{tag.memberCount}</span>
                    </label>
                  ))
                )}

                {selectedTagIds.length > 0 && (
                  <button type="button" className="btn btn-outline mt-2 w-full" onClick={handlePreview}>
                    Preview Recipients ({selectedTagIds.length} tag{selectedTagIds.length !== 1 ? "s" : ""})
                  </button>
                )}
              </div>
            )}

            {/* Individual Members Tab */}
            {sendMode === "members" && (
              <div className="space-y-3 pt-2">
                <div className="relative">
                  <Search className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-3 h-4 w-4 text-base-content/40" />
                  <input
                    type="text"
                    className="input input-bordered input-sm w-full pl-9"
                    placeholder="Search members..."
                    value={memberSearch}
                    onChange={(e) => handleMemberSearch(e.target.value)}
                  />
                </div>

                {/* Search results */}
                {memberSearchLoading && <p className="text-base-content/60 text-xs">Searching...</p>}
                {memberSearchResults.length > 0 && (
                  <div className="max-h-32 overflow-y-auto rounded border border-base-300 bg-base-200/50">
                    {memberSearchResults.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-base-300"
                        onClick={() => {
                          setSelectedMembers((prev) => [...prev, m]);
                          setMemberSearchResults((prev) => prev.filter((r) => r.id !== m.id));
                          resetRecipients();
                        }}
                      >
                        <span className="truncate">{m.name ?? m.email}</span>
                        <span className="ml-auto text-base-content/40 text-xs">{m.email}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Selected members */}
                {selectedMembers.length > 0 && (
                  <div className="space-y-1">
                    <p className="font-medium text-xs">Selected ({selectedMembers.length})</p>
                    <div className="flex flex-wrap gap-1">
                      {selectedMembers.map((m) => (
                        <span key={m.id} className="badge badge-outline gap-1">
                          {m.name ?? m.email}
                          <button
                            type="button"
                            className="hover:text-error"
                            onClick={() => {
                              setSelectedMembers((prev) => prev.filter((p) => p.id !== m.id));
                              resetRecipients();
                            }}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {selectedMembers.length > 0 && (
                  <button type="button" className="btn btn-outline mt-2 w-full" onClick={handlePreview}>
                    Preview Recipients ({selectedMembers.length} member{selectedMembers.length !== 1 ? "s" : ""})
                  </button>
                )}
              </div>
            )}

            {/* Segment Tab */}
            {sendMode === "segment" && (
              <div className="space-y-3 pt-2">
                {segmentCountsLoading ? (
                  <p className="text-base-content/60 text-sm">Loading segments...</p>
                ) : (
                  (Object.keys(SEGMENT_LABELS) as readonly SegmentKey[]).map((key) => {
                    const count = segmentCounts?.[key];
                    return (
                      <label key={key} className="flex cursor-pointer items-center gap-3">
                        <input
                          type="radio"
                          name="segment"
                          className="radio"
                          checked={selectedSegment === key}
                          onChange={() => setSelectedSegment(key)}
                        />
                        <span className="text-sm">{SEGMENT_LABELS[key]}</span>
                        <span className="badge badge-outline ml-auto">{count ?? "—"}</span>
                      </label>
                    );
                  })
                )}
              </div>
            )}

            {/* Recipient preview (shared across filter/tags/members modes) */}
            {sendMode !== "segment" && recipients !== null && (
              <div className="mt-3 space-y-2">
                <div className="text-center">
                  <span className="badge badge-secondary px-4 py-2 text-lg">{recipients.length} recipients</span>
                </div>
                {recipients.length > 0 && (
                  <div className="max-h-48 overflow-y-auto rounded border border-base-300 bg-base-200/50 p-2">
                    <ul className="space-y-1 text-sm">
                      {recipients.map((r) => (
                        <li key={r.id} className="truncate" title={r.email}>
                          {r.name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
