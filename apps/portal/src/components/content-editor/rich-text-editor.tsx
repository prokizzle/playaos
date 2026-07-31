"use client";

import { useEffect } from "react";

import type { Content } from "@tiptap/core";
import CharacterCount from "@tiptap/extension-character-count";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

import { toTiptapJSON } from "@/lib/tiptap-content";

/** TipTap `Content` ↔ our local `TiptapJSON` at the editor boundary. */
function toEditorContent(value: unknown): Content {
  return toTiptapJSON(value) as Content;
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = "Start writing…",
  className = "",
}: {
  value?: unknown; // TipTap JSON document
  onChange?: (json: unknown) => void;
  placeholder?: string;
  className?: string;
}) {
  const editor = useEditor({
    extensions: [StarterKit, Placeholder.configure({ placeholder }), CharacterCount],
    content: toEditorContent(value),
    onUpdate: ({ editor: e }) => {
      onChange?.(e.getJSON());
    },
  });

  // Sync external value changes (e.g. when switching between templates).
  // Treat null/undefined as the canonical empty doc so the editor actually
  // clears when a parent resets state — the prior `if (value)` guard left
  // stale content in place after a switch.
  useEffect(() => {
    if (!editor) return;
    const next = toEditorContent(value);
    if (JSON.stringify(editor.getJSON()) !== JSON.stringify(next)) {
      editor.commands.setContent(next);
    }
  }, [editor, value]);

  return (
    <div className={`prose max-w-none ${className}`}>
      <EditorContent editor={editor} />
    </div>
  );
}
