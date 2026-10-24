"use client";

import { type ReactNode, useId, useOptimistic, useRef, useState } from "react";

import { ActionForm, type ActionFormField, type ActionFormResult } from "./ActionForm";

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
  enabledTabs?: ("notes" | "tags" | "score")[];
  disabled?: boolean;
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
export function AnnotationPanel(props: AnnotationPanelProps) {
  return <AnnotationPanelContent key={props.applicationId} {...props} />;
}

function AnnotationPanelContent({
  applicationId,
  noteFields,
  tagFields,
  scoreFields,
  onAddNote,
  onSetTags,
  onSetScore,
  children,
  enabledTabs = ["notes", "tags", "score"],
  disabled = false,
}: AnnotationPanelProps) {
  const id = useId();
  const tabs = TABS.filter((tab) => enabledTabs.includes(tab.key));
  const [selected, setSelected] = useState<Tab>(tabs[0]?.key ?? "notes");
  const activeTab = tabs.some((tab) => tab.key === selected) ? selected : tabs[0]?.key;
  const [pending, setPending] = useOptimistic(false);
  const writing = useRef(false);
  const buttons = useRef(new Map<Tab, HTMLButtonElement>());
  const actions = { notes: onAddNote, tags: onSetTags, score: onSetScore };
  async function submit(tab: Tab, payload: FormData): Promise<ActionFormResult> {
    if (writing.current || disabled) return { ok: false, error: "Another annotation is being saved." };
    writing.current = true;
    setPending(true);
    payload.set("id", applicationId);
    payload.set("applicationId", applicationId);
    try {
      return await actions[tab](payload);
    } finally {
      writing.current = false;
    }
  }
  const fields = {
    notes: noteFields ?? [{ name: "note", type: "textarea" as const, label: "Add Note", required: true }],
    tags: tagFields ?? [{ name: "tags", type: "text" as const, label: "Tags (comma-separated)" }],
    score: scoreFields ?? [{ name: "score", type: "number" as const, label: "Score", required: true }],
  };
  return (
    <div>
      <div role="tablist" aria-label="Application annotations" aria-orientation="horizontal">
        {tabs.map(({ key, label }, index) => (
          <button
            key={key}
            ref={(node) => {
              if (node) buttons.current.set(key, node);
              else buttons.current.delete(key);
            }}
            id={`${id}-${key}-tab`}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            aria-controls={`${id}-${key}-panel`}
            tabIndex={activeTab === key ? 0 : -1}
            disabled={disabled || pending}
            onClick={() => setSelected(key)}
            onKeyDown={(event) => {
              let next: number;
              if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
              else if (event.key === "ArrowLeft") next = (index + tabs.length - 1) % tabs.length;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = tabs.length - 1;
              else return;
              event.preventDefault();
              const tab = tabs[next];
              if (tab) {
                setSelected(tab.key);
                buttons.current.get(tab.key)?.focus();
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {children}
      {tabs.map(({ key }) => (
        <div
          key={key}
          id={`${id}-${key}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-${key}-tab`}
          hidden={activeTab !== key}
        >
          <fieldset disabled={disabled || pending}>
            <ActionForm
              action={(payload) => submit(key, payload)}
              fields={fields[key]}
              submitLabel={key === "notes" ? "Add Note" : key === "tags" ? "Set Tags" : "Set Score"}
            />
          </fieldset>
        </div>
      ))}
    </div>
  );
}
