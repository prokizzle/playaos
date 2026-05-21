"use client";

import { useEffect } from "react";

import CharacterCount from "@tiptap/extension-character-count";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

const EMPTY_TIPTAP_DOC = { type: "doc", content: [] } as const;

export function RichTextEditor({
  value,
  onChange,
  placeholder = "Start writing…",
  className = "",
}: {
  value?: unknown; // Tiptap JSON document
  onChange?: (json: unknown) => void;
  placeholder?: string;
  className?: string;
}) {
  const editor = useEditor({
    extensions: [StarterKit, Placeholder.configure({ placeholder }), CharacterCount],
    // biome-ignore lint/suspicious/noExplicitAny: Tiptap content accepts any JSON
    content: (value ?? EMPTY_TIPTAP_DOC) as any,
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
    const next = value ?? EMPTY_TIPTAP_DOC;
    if (JSON.stringify(editor.getJSON()) !== JSON.stringify(next)) {
      // biome-ignore lint/suspicious/noExplicitAny: Tiptap content accepts any JSON
      editor.commands.setContent(next as any);
    }
  }, [editor, value]);

  return (
    <div className={`prose max-w-none ${className}`}>
      <EditorContent editor={editor} />
    </div>
  );
}
