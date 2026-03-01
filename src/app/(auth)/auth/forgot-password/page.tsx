import { getLogoProps } from "@/lib/sanity/site-settings";

import { ForgotPasswordForm } from "./forgot-password-form";

export default async function ForgotPasswordPage() {
  const logo = await getLogoProps();

  return <ForgotPasswordForm logoSrc={logo.src} />;
}
