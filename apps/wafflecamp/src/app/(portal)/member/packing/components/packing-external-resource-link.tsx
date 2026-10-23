import type { JSX } from "react";

import { ExternalLink } from "lucide-react";

export function PackingExternalResourceLink(): JSX.Element {
  return (
    <div className="text-center">
      <a
        href="https://docs.google.com/spreadsheets/u/0/d/1t2KvCRFsTvoLiFeo9ewsCgPUFzfgo0Re3AgDq05AdlU/pub"
        target="_blank"
        rel="noopener noreferrer"
        className="link link-primary inline-flex items-center gap-1 text-sm"
      >
        <ExternalLink className="h-4 w-4" />
        View full Burning Man packing spreadsheet
      </a>
    </div>
  );
}
