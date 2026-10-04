import { CheckCircle } from "lucide-react";

import { paidMessagePrefix, paidMessageSuffix } from "../copy";

export function PaidAlert({ selectedTierName }: { selectedTierName: string | null }) {
  return (
    <div role="status" className="alert alert-success">
      <CheckCircle className="h-5 w-5" />
      <span>
        {paidMessagePrefix}
        {selectedTierName ? ` (${selectedTierName} tier)` : ""}
        {paidMessageSuffix}
      </span>
    </div>
  );
}
