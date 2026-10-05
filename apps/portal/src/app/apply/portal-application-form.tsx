"use client";

import { useMemo } from "react";

import { createClient } from "@playaos/api-client";
import { ApplicationForm, PlayaOSProvider } from "@playaos/react";

interface PortalApplicationFormProps {
  apiUrl: string;
  campKey: string;
  orgId: string;
  referralCode: string;
}

export function PortalApplicationForm({ apiUrl, campKey, orgId, referralCode }: PortalApplicationFormProps) {
  const client = useMemo(() => createClient({ baseUrl: apiUrl, apiKey: campKey }), [apiUrl, campKey]);

  return (
    <PlayaOSProvider client={client}>
      <ApplicationForm
        orgId={orgId}
        referralCode={referralCode}
        className="portal-application-form"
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
