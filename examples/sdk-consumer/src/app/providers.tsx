"use client";

import type { ReactNode } from "react";

import { PlayaOSProvider } from "@playaos/sdk";

interface Props {
  apiKey: string;
  organization: string;
  children: ReactNode;
}

export function Providers({ apiKey, organization, children }: Props) {
  return (
    <PlayaOSProvider apiKey={apiKey} organization={organization}>
      {children}
    </PlayaOSProvider>
  );
}
