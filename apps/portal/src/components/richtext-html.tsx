import { cn } from "@playa-os/portal-ui/lib/utils";

/**
 * Renders CMS-authored HTML (e.g. from Sanity richtext) via dangerouslySetInnerHTML.
 * Applies scoped prose-like styles for paragraphs, links, lists, and emphasis.
 */
export function RichText({ html, className }: { html: string; className?: string }) {
  return (
    <div
      className={cn(
        "[&_p:last-child]:mb-0 [&_p]:mb-2",
        "[&_a]:text-primary [&_a]:underline",
        "[&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-5",
        "[&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5",
        "[&_li]:mb-1",
        "[&_strong]:font-semibold",
        className,
      )}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: CMS content is editor-authored
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
