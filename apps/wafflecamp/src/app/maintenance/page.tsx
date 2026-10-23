import Image from "next/image";

import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";

export const metadata: Metadata = {
  title: "Down for maintenance",
  robots: { index: false, follow: false },
};

/**
 * Served for page routes while `MAINTENANCE_MODE=true` (see `src/middleware.ts`).
 * Static and DB-free on purpose — it must render even when the camp database or
 * the PlayaOS API is the thing under maintenance.
 */
export default function MaintenancePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-base-200 p-6">
      <div className="card w-full max-w-md bg-base-100 shadow">
        <div className="card-body items-center gap-3 text-center">
          <Image src="/icon.webp" alt="" width={64} height={64} className="h-16 w-16 rounded-full" aria-hidden="true" />
          <h1 className="card-title">{APP_CONFIG.name} is temporarily unavailable</h1>
          <p className="text-base-content/70 text-sm">
            We&apos;re doing scheduled migration work. Please check back shortly — nothing you have already entered is
            lost.
          </p>
          <a className="btn btn-primary btn-sm" href="/">
            Try again
          </a>
        </div>
      </div>
    </main>
  );
}
