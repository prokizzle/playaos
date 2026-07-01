import Link from "next/link";

import { ArrowLeft } from "lucide-react";

import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

import { DeleteAccountButton, NameForm } from "./client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Settings — PlayaOS",
};

export default async function SettingsPage() {
  const account = await requirePublicAccount();

  return (
    <div className="mx-auto max-w-lg space-y-8">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 text-base-content/60 text-sm hover:text-base-content"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to dashboard
      </Link>

      <div>
        <h1 className="font-semibold text-2xl text-base-content">Account settings</h1>
        <p className="mt-1 text-base-content/60">Manage your PlayaOS account.</p>
      </div>

      <div className="space-y-6">
        <section className="card bg-base-100 shadow-sm">
          <div className="card-body gap-4">
            <h2 className="card-title text-base">Name</h2>
            <NameForm firstName={account.firstName} lastName={account.lastName} />
          </div>
        </section>

        <section className="card bg-base-100 shadow-sm">
          <div className="card-body gap-4">
            <h2 className="card-title text-base">Email</h2>
            <input
              type="email"
              value={account.email ?? ""}
              readOnly
              disabled
              aria-label="Email address"
              className="input input-bordered w-full max-w-sm"
            />
            <p className="text-base-content/50 text-xs">
              Email is managed through your login provider and cannot be changed here.
            </p>
          </div>
        </section>

        <section className="card border-error/30 bg-base-100 shadow-sm">
          <div className="card-body gap-4">
            <h2 className="card-title text-base text-error">Danger zone</h2>
            <p className="text-base-content/60 text-sm">
              Deactivating your account removes access to the dashboard. This action cannot be undone from the
              dashboard.
            </p>
            <DeleteAccountButton />
          </div>
        </section>
      </div>
    </div>
  );
}
