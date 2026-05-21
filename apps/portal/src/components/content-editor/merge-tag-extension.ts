import { mergeAttributes, Node } from "@tiptap/core";

/**
 * Tiptap inline node that renders merge tag variables like {{member_name}}.
 * Used in email template editor.
 */
export const MergeTag = Node.create({
  name: "mergeTag",
  group: "inline",
  inline: true,
  atom: true,

  addAttributes() {
    return {
      variable: { default: "" },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-merge-tag]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-merge-tag": node.attrs.variable,
        class: "inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 font-mono text-xs text-primary",
      }),
      `{{${node.attrs.variable}}}`,
    ];
  },
});
