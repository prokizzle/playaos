"use client";

import type { ElementType } from "react";
import { useState } from "react";

import { saveOrgContent } from "@/lib/content/save-org-content";

import { useEditMode } from "./edit-mode-context";

export function EditableText({
  contentKey,
  defaultValue = "",
  as: Tag = "p",
  className = "",
}: {
  contentKey: string;
  defaultValue?: string;
  as?: ElementType;
  className?: string;
}) {
  const { editMode } = useEditMode();
  const [value, setValue] = useState(defaultValue);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");

  const handleBlur = async (e: React.FocusEvent<HTMLElement>) => {
    const newValue = e.currentTarget.textContent ?? "";
    if (newValue === value) return;
    setValue(newValue);
    setSaving("saving");
    await saveOrgContent(contentKey, { valueText: newValue });
    setSaving("saved");
    setTimeout(() => setSaving("idle"), 2000);
  };

  if (!editMode) return <Tag className={className}>{value}</Tag>;

  return (
    <div className="group relative">
      <Tag
        className={`${className} rounded px-1 outline-dashed outline-1 outline-primary/30 focus:outline-2 focus:outline-primary`}
        contentEditable
        suppressContentEditableWarning
        onBlur={handleBlur}
      >
        {value}
      </Tag>
      {saving === "saved" && <span className="absolute -top-5 right-0 text-success text-xs">Saved ✓</span>}
    </div>
  );
}
