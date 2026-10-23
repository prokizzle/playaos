"use client";

import { useEffect } from "react";

import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Heading1, Heading2, Heading3, Italic, List, ListOrdered, Redo, Undo } from "lucide-react";

interface ContractEditorProps {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
}

export function ContractEditor({
  content,
  onChange,
  placeholder = "Start writing your contract...",
}: ContractEditorProps) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Placeholder.configure({ placeholder }),
    ],
    content,
    onUpdate: ({ editor: e }) => {
      onChange(e.getHTML());
    },
    editorProps: {
      attributes: {
        class: "prose prose-sm max-w-none focus:outline-none min-h-[400px] px-4 py-3",
      },
    },
  });

  // Sync editor content when the content prop changes after initial mount
  useEffect(() => {
    if (editor && content !== editor.getHTML()) {
      editor.commands.setContent(content, { emitUpdate: false });
    }
  }, [editor, content]);

  if (!editor) return null;

  const toolbarBtnClass = (isActive: boolean) => `btn btn-sm btn-ghost ${isActive ? "btn-active bg-base-200" : ""}`;

  return (
    <div className="rounded-lg border border-base-300">
      <div
        className="flex flex-wrap items-center gap-0.5 border-base-300 border-b bg-base-200/50 p-1"
        role="toolbar"
        aria-label="Formatting options"
      >
        <button
          type="button"
          className={toolbarBtnClass(editor.isActive("heading", { level: 1 }))}
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          title="Heading 1"
          aria-label="Heading 1"
        >
          <Heading1 className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={toolbarBtnClass(editor.isActive("heading", { level: 2 }))}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          title="Heading 2"
          aria-label="Heading 2"
        >
          <Heading2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={toolbarBtnClass(editor.isActive("heading", { level: 3 }))}
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          title="Heading 3"
          aria-label="Heading 3"
        >
          <Heading3 className="h-4 w-4" />
        </button>

        <div className="mx-1 h-4 w-px bg-base-300" aria-hidden="true" />

        <button
          type="button"
          className={toolbarBtnClass(editor.isActive("bold"))}
          onClick={() => editor.chain().focus().toggleBold().run()}
          title="Bold"
          aria-label="Bold"
        >
          <Bold className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={toolbarBtnClass(editor.isActive("italic"))}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          title="Italic"
          aria-label="Italic"
        >
          <Italic className="h-4 w-4" />
        </button>

        <div className="mx-1 h-4 w-px bg-base-300" aria-hidden="true" />

        <button
          type="button"
          className={toolbarBtnClass(editor.isActive("bulletList"))}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          title="Bullet List"
          aria-label="Bullet List"
        >
          <List className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={toolbarBtnClass(editor.isActive("orderedList"))}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          title="Numbered List"
          aria-label="Numbered List"
        >
          <ListOrdered className="h-4 w-4" />
        </button>

        <div className="mx-1 h-4 w-px bg-base-300" aria-hidden="true" />

        <button
          type="button"
          className={toolbarBtnClass(false)}
          onClick={() => editor.chain().focus().undo().run()}
          title="Undo"
          aria-label="Undo"
        >
          <Undo className="h-4 w-4" />
        </button>
        <button
          type="button"
          className={toolbarBtnClass(false)}
          onClick={() => editor.chain().focus().redo().run()}
          title="Redo"
          aria-label="Redo"
        >
          <Redo className="h-4 w-4" />
        </button>
      </div>

      <EditorContent editor={editor} />
    </div>
  );
}
