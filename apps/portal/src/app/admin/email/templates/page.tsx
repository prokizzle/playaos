import type { JSX } from "react";

import { requireAdminContext } from "@playa-os/portal-auth/context";

import { EmailTemplatesPage } from "./email-templates-page";

export default async function AdminEmailTemplatesPage(): Promise<JSX.Element> {
  await requireAdminContext();
  return <EmailTemplatesPage />;
}
