"use client";

import { useEffect, useState } from "react";

/**
 * The PlayaOS apply form as a web component. The camp key is browser-safe: PlayaOS accepts it only
 * from the origins on the key's allowlist, so add this site's origin there.
 */
export function ApplyEmbed({ campKey }: { campKey: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // Registers <playaos-apply> once; the import is client-only because it touches customElements.
    import("@playaos/embed-sdk").catch(() => setFailed(true));
  }, []);

  if (failed) {
    return (
      <div role="alert" className="alert alert-warning">
        The application form could not load. Refresh the page to try again.
      </div>
    );
  }
  return (
    <div className="rounded-box border border-base-300 bg-base-100 p-6 shadow-sm">
      <playaos-apply camp-key={campKey} />
    </div>
  );
}
