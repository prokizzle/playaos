import type React from "react";

/**
 * Convert newline-delimited text into React elements with <br /> tags.
 * Email clients don't reliably support white-space: pre-wrap,
 * so this produces universally compatible HTML.
 */
export function nl2br(text: string): React.ReactNode[] {
  return text.split("\n").map((line, i, arr) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: stable text content
    <span key={i}>
      {line}
      {i < arr.length - 1 && <br />}
    </span>
  ));
}
