/**
 * Bare layout for embeddable pages (no header, footer, or chrome).
 * Used by the mobile app to render widgets inside a WebView.
 */
export default function EmbedLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
