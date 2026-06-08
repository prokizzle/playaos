"use client";

import { type ReactNode, useState } from "react";

import { ActionButton } from "./ActionButton";
import { ActionForm, type ActionFormField, type ActionFormResult } from "./ActionForm";
import { Button } from "./Button";

export interface AnnotationPanelProps {
  applicationId: string;
  /** Note form fields */
  noteFields?: ActionFormField[];
  /** Tags form fields */
  tagFields?: ActionFormField[];
  /** Score form fields */
  scoreFields?: ActionFormField[];
  onAddNote: (payload: FormData) => ActionFormResult | Promise<ActionFormResult>;
  onSetTags: (payload: FormData) => ActionFormResult | Promise<ActionFormResult>;
  onSetScore: (payload: FormData) => ActionFormResult | Promise<ActionFormResult>;
  /** Row content above tabs (annotations to display) */
  children?: ReactNode;
}

type Tab = "notes" | "tags" | "score";

const TABS: Array<{ key: Tab; label: string }> = [
  { key: "notes", label: "Notes" },
  { key: "tags", label: "Tags" },
  { key: "score", label: "Score" },
];

/**
 * Tabbed annotation panel for application detail pages.
 *
 * Three tabs: Notes (ActionForm), Tags (ActionButton per tag), Score (ActionForm).
 * Each tab independently handles pending/error state via the underlying primitives.
 */
export function AnnotationPanel({
  applicationId,
  noteFields,
  tagFields,
  scoreFields,
  onAddNote,
  onSetTags,
  onSetScore,
  children,
}: AnnotationPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>("notes");

  return (
    <div>
      <div role="tablist" style={{ display: "flex", gap: "0.25rem", marginBottom: "1rem" }}>
        {TABS.map(({ key, label }) => (
          <Button
            key={key}
            type="button"
            variant={activeTab === key ? "primary" : "ghost"}
            size="sm"
            role="tab"
            aria-selected={activeTab === key}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {children}

      {activeTab === "notes" && (
        <ActionForm
          action={onAddNote}
          fields={noteFields ?? [{ name: "note", type: "textarea", label: "Add Note", required: true }]}
          submitLabel="Add Note"
        />
      )}

      {activeTab === "tags" && (
        <ActionForm
          action={onSetTags}
          fields={tagFields ?? [{ name: "tags", type: "text", label: "Tags (comma-separated)" }]}
          submitLabel="Set Tags"
        />
      )}

      {activeTab === "score" && (
        <ActionForm
          action={onSetScore}
          fields={scoreFields ?? [{ name: "score", type: "number", label: "Score", required: true }]}
          submitLabel="Set Score"
        />
      )}
    </div>
  );
}
