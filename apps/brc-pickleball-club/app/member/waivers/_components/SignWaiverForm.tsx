"use client";

import { WaiverSigner } from "@playaos/ui";
import { signWaiverThrow } from "../actions";

export function SignWaiverForm({
  waiverId,
  applicationId,
  signerName,
}: {
  waiverId: string;
  applicationId: string | null;
  signerName: string;
}) {
  if (!applicationId) {
    return (
      <p className="mt-4 text-sm text-amber-600">
        Could not link your application. Contact the camp organizers to sign this waiver.
      </p>
    );
  }

  return (
    <div className="mt-4">
      <WaiverSigner
        waiverId={waiverId}
        applicationId={applicationId}
        signerName={signerName}
        action={signWaiverThrow}
        onSuccess={() => window.location.reload()}
      />
    </div>
  );
}
