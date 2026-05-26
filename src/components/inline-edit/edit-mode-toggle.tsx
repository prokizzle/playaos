"use client";

import { Button } from "@playaos/ui-kit";

import { useCan } from "@/hooks/use-ability";

import { useEditMode } from "./edit-mode-context";

export function EditModeToggle() {
  const { editMode, setEditMode } = useEditMode();
  const canEdit = useCan("manage", "OrgContent");
  if (!canEdit) return null;

  return (
    <Button
      variant={editMode ? "primary" : "ghost"}
      size="sm"
      className={`fixed right-4 bottom-4 z-50 shadow-lg ${!editMode ? "border" : ""}`}
      onClick={() => setEditMode(!editMode)}
    >
      {editMode ? "✓ Done editing" : "✏ Edit page"}
    </Button>
  );
}
