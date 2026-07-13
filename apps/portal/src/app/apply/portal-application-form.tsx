"use client";

import { useState } from "react";

import { createClient } from "@playaos/api-client";
import { ApplicationForm, PlayaOSProvider } from "@playaos/react";

interface PortalApplicationFormProps {
  apiUrl: string;
  campKey: string;
  orgId: string;
  referralCode: string;
}

export function PortalApplicationForm({ apiUrl, campKey, orgId, referralCode }: PortalApplicationFormProps) {
  const [client] = useState(() => createClient({ baseUrl: apiUrl, apiKey: campKey }));

  return (
    <PlayaOSProvider client={client}>
      <ApplicationForm
        orgId={orgId}
        referralCode={referralCode}
        acknowledgmentContent={
          <>
            I understand that applying does not guarantee acceptance and that I am expected to participate in camp life
            if accepted.
          </>
        }
      />
    </PlayaOSProvider>
  );
}
