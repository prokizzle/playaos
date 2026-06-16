import { Card } from "@playaos/ui-kit";

import { chooseTierTitle } from "../copy";

export function DuesNotConfigured() {
  return (
    <Card title={chooseTierTitle}>
      <p className="text-base-content/70 text-sm">
        Your camp hasn&apos;t finished setting up dues yet — please check back later or contact your camp leadership.
      </p>
    </Card>
  );
}
