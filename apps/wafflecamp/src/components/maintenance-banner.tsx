import type { ReactElement } from "react";

import { TriangleAlert } from "lucide-react";

interface MaintenanceBannerProps {
  message: string;
}

export function MaintenanceBanner({ message }: MaintenanceBannerProps): ReactElement {
  return (
    <div role="alert" className="alert alert-warning border-warning/30 bg-warning/10">
      <TriangleAlert className="h-6 w-6 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
