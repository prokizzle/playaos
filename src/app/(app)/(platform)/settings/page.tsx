import Link from "next/link";
import { redirect } from "next/navigation";

import { Button, Card } from "@playaos/ui-kit";

import { getPlatformUser } from "@/lib/auth/platform";

import { SignOutButton } from "./sign-out-button";

export default async function ConsoleSettingsPage() {
  const user = await getPlatformUser();

  if (!user) {
    redirect("/login");
  }

  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Account Settings</h1>

      <Card title="Profile">
        <fieldset className="fieldset">
          <span className="fieldset-legend">Name</span>
          <p className="text-base-content">
            {user.firstName} {user.lastName}
          </p>
        </fieldset>
        <fieldset className="fieldset">
          <span className="fieldset-legend">Email</span>
          <p className="text-base-content">{user.email}</p>
        </fieldset>
        <div className="mt-4 flex gap-2">
          <SignOutButton />
        </div>
      </Card>

      <Card title="Platform Email" className="mt-8">
        <p className="mb-4 text-base-content/60 text-sm">
          Configure the email provider used for platform-level emails.
        </p>
        <Button asChild variant="outline">
          <Link href="/settings/integrations">Manage email provider</Link>
        </Button>
      </Card>
    </div>
  );
}
