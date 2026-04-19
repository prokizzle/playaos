"use client";

import { LoginCard } from "@/components/auth/login-card";

interface PortalLoginFormProps {
  orgName: string;
  googleEnabled: boolean;
  appleEnabled: boolean;
  passkeysEnabled: boolean;
}

export function PortalLoginForm({ orgName, googleEnabled, appleEnabled, passkeysEnabled }: PortalLoginFormProps) {
  return (
    <LoginCard
      title={`Sign in to ${orgName}`}
      googleEnabled={googleEnabled}
      appleEnabled={appleEnabled}
      passkeysEnabled={passkeysEnabled}
      signUpHref="/apply"
      signUpLabel="Apply to join"
    />
  );
}
