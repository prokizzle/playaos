import Link from "next/link";

import { LayoutDashboard, ShieldOff } from "lucide-react";

export default function AdminForbidden() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center p-4 text-center">
      <div className="max-w-md space-y-8">
        <div className="space-y-4">
          <div className="flex justify-center">
            <div className="rounded-full bg-error/10 p-6 text-error">
              <ShieldOff className="h-16 w-16" />
            </div>
          </div>
          <h1 className="font-bold text-5xl">403</h1>
          <h2 className="font-semibold text-2xl uppercase tracking-widest">VIP Area</h2>
          <p className="text-base-content/60">
            This part of camp ops requires a higher permission level. Talk to a super admin if you think you should have
            the keys to this particular art car.
          </p>
        </div>

        <div className="flex justify-center gap-3">
          <Link href="/admin/dashboard" className="btn btn-outline gap-2">
            <LayoutDashboard className="h-4 w-4" />
            Admin Dashboard
          </Link>
        </div>

        <div className="text-base-content/40 text-xs italic">
          &ldquo;Not all who wander are lost &mdash; but you definitely don&apos;t have access.&rdquo;
        </div>
      </div>
    </div>
  );
}
