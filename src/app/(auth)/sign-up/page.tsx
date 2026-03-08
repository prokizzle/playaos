import type { Metadata } from "next";

import { SignUpForm } from "./sign-up-form";

export const metadata: Metadata = {
  title: "Create Account | PlayaOS",
};

export default function SignUpPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-base-200">
      <SignUpForm />
    </div>
  );
}
