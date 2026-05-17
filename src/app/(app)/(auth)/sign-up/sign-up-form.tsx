"use client";

import { LoginCard } from "@playaos/auth-ui";

interface SignUpFormProps {
  googleEnabled: boolean;
  appleEnabled: boolean;
}

export function SignUpForm({ googleEnabled, appleEnabled }: SignUpFormProps) {
  return (
    <LoginCard
      title="Sign in to PlayaOS"
      signUpTitle="Create your account"
      defaultView="sign-up"
      googleEnabled={googleEnabled}
      appleEnabled={appleEnabled}
      passkeysEnabled={false}
      signUpHref="/sign-up"
      signInHref="/login"
      redirectUrl="/orgs/new"
      signUpRedirectUrl="/orgs/new"
      ssoCallbackUrl="/login/sso-callback"
    />
  );
}
