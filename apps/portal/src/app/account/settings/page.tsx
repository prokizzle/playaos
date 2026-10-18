import Link from "next/link";

import { requireOrgContext } from "@playa-os/portal-auth/context";

import { GateShellLayout } from "@/components/gate-shell-layout";
import { UserMenu } from "@/components/user-menu";
import { redirectMissingProfileToNoAccess } from "@/lib/auth/no-access";
import { getGravatarUrl } from "@/lib/gravatar";

import AccountSettings from "../../member/settings/account/account-settings";
import MemberSettingsLayout from "../../member/settings/layout";

/** Credential management is independent of camp preparation and its persistent layout. */
export default async function AccountSettingsPage() {
  let context: Awaited<ReturnType<typeof requireOrgContext>>;
  try {
    context = await requireOrgContext();
  } catch (error) {
    redirectMissingProfileToNoAccess(error);
    throw error;
  }
  const { email } = context;
  return (
    <GateShellLayout
      navbarLogo={
        <Link href="/member/dashboard" className="btn btn-ghost">
          Back to camp
        </Link>
      }
      userMenuSlot={<UserMenu name={null} profilePhotoPath={null} gravatarUrl={getGravatarUrl(email ?? "", 64)} />}
    >
      <div className="mx-auto w-full max-w-5xl">
        <MemberSettingsLayout>
          <AccountSettings />
        </MemberSettingsLayout>
      </div>
    </GateShellLayout>
  );
}
