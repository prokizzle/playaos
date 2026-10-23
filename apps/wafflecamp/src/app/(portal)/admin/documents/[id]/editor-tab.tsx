"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ArrowDown, ArrowUp, Eye, GripVertical, Plus, Trash2 } from "lucide-react";

import { ContractEditor } from "@/components/contracts/contract-editor";
import { renderContractHtml } from "@/lib/documents/contract-template";
import { logError } from "@/lib/errors/logger";
import type { ContractSection, DocumentRow, LetterheadConfig } from "@/types/documents";

import type { DocumentDetailActions } from "./document-detail-tabs";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface EditableSection {
  readonly clientId: string;
  readonly serverId: string | null;
  readonly title: string;
  readonly bodyHtml: string;
  readonly sortOrder: number;
  readonly collapsed: boolean;
}

interface EditorTabProps {
  readonly document: DocumentRow;
  readonly sections: ContractSection[];
  readonly template: LetterheadConfig;
  readonly actions: Pick<DocumentDetailActions, "saveSections" | "getRenderedContract">;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function generateClientId(): string {
  return crypto.randomUUID();
}

function toEditable(section: ContractSection): EditableSection {
  return {
    clientId: section.id || generateClientId(),
    serverId: section.id || null,
    title: section.title,
    bodyHtml: section.bodyHtml,
    sortOrder: section.sortOrder,
    collapsed: true,
  };
}

function toSavePayload(
  sections: readonly EditableSection[],
): { id?: string; title: string; bodyHtml: string; sortOrder: number }[] {
  return sections.map((s, index) => ({
    id: s.serverId ?? undefined,
    title: s.title,
    bodyHtml: s.bodyHtml,
    sortOrder: index,
  }));
}

function sectionsAreDirty(current: readonly EditableSection[], initial: readonly ContractSection[]): boolean {
  if (current.length !== initial.length) return true;
  return current.some((cur, i) => {
    const orig = initial[i];
    return (
      (cur.serverId ?? null) !== (orig.id ?? null) ||
      cur.title !== orig.title ||
      cur.bodyHtml !== orig.bodyHtml ||
      cur.sortOrder !== orig.sortOrder
    );
  });
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function EditorTab({ document: doc, sections: initialSections, template, actions }: EditorTabProps) {
  const [sections, setSections] = useState<EditableSection[]>(() => initialSections.map(toEditable));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState("");

  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedSectionsRef = useRef(initialSections);

  const isDirty = useMemo(() => sectionsAreDirty(sections, savedSectionsRef.current), [sections]);

  // Navigation guard
  useEffect(() => {
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      if (isDirty) {
        e.preventDefault();
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  // Cleanup success timer
  useEffect(() => {
    return () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  // ------ Section mutations (immutable) ------

  const updateSection = useCallback(
    (clientId: string, patch: Partial<Pick<EditableSection, "title" | "bodyHtml" | "collapsed">>) => {
      setSections((prev) => prev.map((s) => (s.clientId === clientId ? { ...s, ...patch } : s)));
    },
    [],
  );

  const addSection = useCallback(() => {
    setSections((prev) => [
      ...prev,
      {
        clientId: generateClientId(),
        serverId: null,
        title: `Section ${prev.length + 1}`,
        bodyHtml: "",
        sortOrder: prev.length,
        collapsed: false,
      },
    ]);
  }, []);

  const removeSection = useCallback((clientId: string) => {
    if (!confirm("Delete this section? This cannot be undone after saving.")) return;
    setSections((prev) => {
      const filtered = prev.filter((s) => s.clientId !== clientId);
      return filtered.map((s, i) => ({ ...s, sortOrder: i }));
    });
  }, []);

  const moveSection = useCallback((clientId: string, direction: "up" | "down") => {
    setSections((prev) => {
      const idx = prev.findIndex((s) => s.clientId === clientId);
      if (idx < 0) return prev;
      const swapIdx = direction === "up" ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= prev.length) return prev;

      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[swapIdx];
      next[swapIdx] = temp;
      return next.map((s, i) => ({ ...s, sortOrder: i }));
    });
  }, []);

  const toggleCollapse = useCallback((clientId: string) => {
    setSections((prev) => prev.map((s) => (s.clientId === clientId ? { ...s, collapsed: !s.collapsed } : s)));
  }, []);

  // ------ Save ------

  async function handleSave() {
    setError(null);
    setSuccess(false);
    setSaving(true);
    try {
      const payload = toSavePayload(sections);
      const result = await actions.saveSections(payload);
      if (result.success) {
        // Snapshot current sections as the new saved baseline
        savedSectionsRef.current = sections.map((s, i) => ({
          id: s.serverId ?? "",
          title: s.title,
          bodyHtml: s.bodyHtml,
          sortOrder: i,
        }));
        setSuccess(true);
        if (successTimerRef.current) clearTimeout(successTimerRef.current);
        successTimerRef.current = setTimeout(() => setSuccess(false), 3000);
      } else {
        setError(result.error);
      }
    } catch (err) {
      logError(err, { action: "EditorTab.handleSave" });
      setError("Failed to save sections");
    } finally {
      setSaving(false);
    }
  }

  function handleDiscard() {
    setSections(savedSectionsRef.current.map(toEditable));
    setError(null);
    setSuccess(false);
  }

  // ------ Preview ------

  function handlePreview() {
    const contractSections: ContractSection[] = sections.map((s, i) => ({
      id: s.serverId ?? s.clientId,
      title: s.title,
      bodyHtml: s.bodyHtml,
      sortOrder: i,
    }));

    const html = renderContractHtml({
      template,
      documentName: doc.name,
      sections: contractSections,
    });

    setPreviewHtml(html);
    setPreviewOpen(true);
  }

  return (
    <div className="space-y-4">
      {/* Status messages */}
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div role="alert" className="alert alert-success text-sm">
          <span>Sections saved successfully.</span>
        </div>
      )}

      {/* Section cards */}
      {sections.map((section, index) => (
        <SectionCard
          key={section.clientId}
          section={section}
          index={index}
          totalCount={sections.length}
          onUpdateTitle={(title) => updateSection(section.clientId, { title })}
          onUpdateBody={(bodyHtml) => updateSection(section.clientId, { bodyHtml })}
          onToggleCollapse={() => toggleCollapse(section.clientId)}
          onMoveUp={() => moveSection(section.clientId, "up")}
          onMoveDown={() => moveSection(section.clientId, "down")}
          onDelete={() => removeSection(section.clientId)}
        />
      ))}

      {/* Add section */}
      <button
        type="button"
        className="btn btn-ghost btn-block border-2 border-base-300 border-dashed hover:border-primary/50"
        onClick={addSection}
      >
        <Plus className="h-4 w-4" />
        Add Section
      </button>

      {/* Footer actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-base-300 border-t pt-4">
        <button type="button" className="btn btn-outline btn-sm gap-2" onClick={handlePreview}>
          <Eye className="h-4 w-4" />
          Preview
        </button>

        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost btn-sm" disabled={!isDirty || saving} onClick={handleDiscard}>
            Discard Changes
          </button>
          <button type="button" className="btn btn-primary btn-sm" disabled={!isDirty || saving} onClick={handleSave}>
            {saving ? <span className="loading loading-spinner loading-sm" /> : null}
            Save All Sections
          </button>
        </div>
      </div>

      {/* Preview dialog */}
      {previewOpen && (
        <dialog
          aria-modal="true"
          aria-label="Contract Preview"
          className="modal modal-open"
          onClick={() => setPreviewOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setPreviewOpen(false);
          }}
        >
          <div
            className="modal-box h-[80vh] max-w-4xl p-0"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            role="document"
          >
            <div className="flex items-center justify-between border-base-300 border-b px-4 py-3">
              <h3 className="font-semibold">Contract Preview</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPreviewOpen(false)}>
                ✕
              </button>
            </div>
            <iframe
              title="Contract Preview"
              srcDoc={previewHtml}
              className="h-full w-full"
              style={{ height: "calc(80vh - 56px)" }}
              sandbox="allow-same-origin"
            />
          </div>
          <form method="dialog" className="modal-backdrop">
            <button type="button" onClick={() => setPreviewOpen(false)}>
              close
            </button>
          </form>
        </dialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// SectionCard sub-component
// ---------------------------------------------------------------------------

interface SectionCardProps {
  readonly section: EditableSection;
  readonly index: number;
  readonly totalCount: number;
  readonly onUpdateTitle: (title: string) => void;
  readonly onUpdateBody: (bodyHtml: string) => void;
  readonly onToggleCollapse: () => void;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
  readonly onDelete: () => void;
}

function SectionCard({
  section,
  index,
  totalCount,
  onUpdateTitle,
  onUpdateBody,
  onToggleCollapse,
  onMoveUp,
  onMoveDown,
  onDelete,
}: SectionCardProps) {
  return (
    <div className="card bg-base-100 shadow">
      {/* Header */}
      <div className="card-body select-none flex-row items-center gap-3 border-base-300 border-b px-4 py-3">
        {/* Collapse toggle: grip + section badge */}
        <button
          type="button"
          className="flex cursor-pointer items-center gap-2"
          onClick={onToggleCollapse}
          aria-expanded={!section.collapsed}
          aria-label={`Toggle section ${index + 1}`}
        >
          <GripVertical className="h-5 w-5 shrink-0 text-base-content/30" aria-hidden="true" />
          <span className="badge badge-ghost badge-sm font-mono text-xs">SECTION {index + 1}</span>
        </button>

        {/* Editable title */}
        <input
          type="text"
          className="input input-sm input-ghost flex-1 font-semibold"
          value={section.title}
          onChange={(e) => onUpdateTitle(e.target.value)}
          aria-label={`Section ${index + 1} title`}
        />

        {/* Action buttons */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={index === 0}
            onClick={onMoveUp}
            title="Move up"
            aria-label="Move section up"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            disabled={index === totalCount - 1}
            onClick={onMoveDown}
            title="Move down"
            aria-label="Move section down"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-xs text-error"
            onClick={onDelete}
            title="Delete section"
            aria-label="Delete section"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body — collapsible editor */}
      {!section.collapsed && (
        <div className="card-body p-0">
          <ContractEditor content={section.bodyHtml} onChange={onUpdateBody} placeholder="Write section content..." />
        </div>
      )}
    </div>
  );
}
