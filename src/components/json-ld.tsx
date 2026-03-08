/**
 * Renders a JSON-LD script tag for structured data.
 * Only used with server-side constant data — never with user input.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD requires innerHTML; data is server-side constants only
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />;
}
