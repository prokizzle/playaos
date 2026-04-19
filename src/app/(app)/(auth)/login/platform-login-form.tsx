"use client";

import { LoginCard } from "@/components/auth/login-card";

interface PlatformLoginFormProps {
  googleEnabled: boolean;
  appleEnabled: boolean;
  passkeysEnabled: boolean;
}

export function PlatformLoginForm({ googleEnabled, appleEnabled, passkeysEnabled }: PlatformLoginFormProps) {
  return (
    <LoginCard
      title="Sign in to Playa OS"
      googleEnabled={googleEnabled}
      appleEnabled={appleEnabled}
      passkeysEnabled={passkeysEnabled}
      signUpHref="/sign-up"
      signUpLabel="Get started"
    />
  );
}
