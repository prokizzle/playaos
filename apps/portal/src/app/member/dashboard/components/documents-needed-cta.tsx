import Link from "next/link";

import { CardSection } from "@playa-os/portal-ui/ui/card-section";
import { Button } from "@playaos/ui-kit";

interface Props {
  count: number;
}

/**
 * Inline call-to-action that surfaces when the member has at least one
 * unsigned required document. Hides itself when count is zero.
 */
export function DocumentsNeededCta({ count }: Props) {
  if (count <= 0) return null;
  return (
    <CardSection title="Documents Needed">
      <p className="mb-4 text-base-content/60">
        You have {count} document{count > 1 ? "s" : ""} that need{count > 1 ? "" : "s"} your attention.
      </p>
      <Button asChild variant="primary">
        <Link href="/member/documents">View Documents</Link>
      </Button>
    </CardSection>
  );
}
