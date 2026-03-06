"use client";

import { useEffect } from "react";

import CharacterCount from "@tiptap/extension-character-count";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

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
    content: (value as any) ?? "",
    onUpdate: ({ editor: e }) => {
      onChange?.(e.getJSON());
    },
  });

  // Sync external value changes (e.g. when switching between templates)
  useEffect(() => {
    if (editor && value && JSON.stringify(editor.getJSON()) !== JSON.stringify(value)) {
      // biome-ignore lint/suspicious/noExplicitAny: Tiptap content accepts any JSON
      editor.commands.setContent(value as any);
    }
  }, [editor, value]);

  return (
    <div className={`prose max-w-none ${className}`}>
      <EditorContent editor={editor} />
    </div>
  );
}
