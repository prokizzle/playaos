import { cn } from "@/lib/utils";

/**
 * Renders a pre-built HTML string from blokRichText() via
 * `dangerouslySetInnerHTML`. Applies scoped prose-like styles so that
 * `<p>`, `<strong>`, `<em>`, `<a>`, `<ul>`, `<ol>`, and `<li>` look
 * reasonable without pulling in a full Tailwind Typography plugin.
 *
 * The upstream helper escapes plain text and sanitizes trusted fallback HTML.
 */
export function RichText({ html, className }: { html: string; className?: string }) {
  return (
    <div
      className={cn(
        // Scoped prose styles
        "[&_p:last-child]:mb-0 [&_p]:mb-2",
        "[&_a]:text-primary [&_a]:underline",
        "[&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-5",
        "[&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5",
        "[&_li]:mb-1",
        "[&_strong]:font-semibold",
        className,
      )}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: html comes from blokRichText(), which escapes or sanitizes before rendering
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
