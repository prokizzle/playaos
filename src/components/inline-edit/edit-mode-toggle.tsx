"use client";

import { useCan } from "@/hooks/use-ability";

import { useEditMode } from "./edit-mode-context";

export function EditModeToggle() {
  const { editMode, setEditMode } = useEditMode();
  const canEdit = useCan("manage", "OrgContent");
  if (!canEdit) return null;

  return (
    <button
      type="button"
      className={`btn btn-sm fixed right-4 bottom-4 z-50 shadow-lg ${editMode ? "btn-primary" : "btn-ghost border"}`}
      onClick={() => setEditMode(!editMode)}
    >
      {editMode ? "✓ Done editing" : "✏ Edit page"}
    </button>
  );
}
