import Image from "next/image";

import { getLogoProps } from "@/lib/sanity/site-settings";

import { ResetPasswordForm } from "./reset-password-form";

export default async function ResetPasswordPage() {
  const logo = await getLogoProps();
  return (
    <div className="flex min-h-dvh items-center justify-center bg-base-100 p-6">
      <div className="w-full max-w-md">
        <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
          <div className="space-y-6 bg-white px-6 py-8">
            <div className="flex flex-col items-center gap-4">
              <Image src={logo.src} alt={logo.alt} width={48} height={48} className="rounded-xl" />
              <h1 className="font-semibold text-2xl tracking-tight">Set a new password</h1>
              <p className="text-center text-base-content/60 text-sm">
                Choose a new password for your account. Must be at least 8 characters.
              </p>
            </div>
            <ResetPasswordForm />
          </div>
        </div>
      </div>
    </div>
  );
}
