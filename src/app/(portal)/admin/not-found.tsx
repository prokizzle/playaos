import Link from "next/link";

import { Compass, LayoutDashboard, Users } from "lucide-react";

export default function AdminNotFound() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center p-4 text-center">
      <div className="max-w-md space-y-8">
        <div className="space-y-4">
          <div className="flex justify-center">
            <div className="rounded-full bg-primary/10 p-6 text-primary">
              <Compass className="h-16 w-16 animate-pulse" />
            </div>
          </div>
          <h1 className="font-bold text-5xl">404</h1>
          <h2 className="font-semibold text-2xl uppercase tracking-widest">Page Not Found</h2>
          <p className="text-base-content/60">This admin page doesn&apos;t exist. It may have been moved or removed.</p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Link href="/admin/dashboard" className="btn btn-outline gap-2">
            <LayoutDashboard className="h-4 w-4" />
            Dashboard
          </Link>
          <Link href="/admin/members" className="btn btn-outline gap-2">
            <Users className="h-4 w-4" />
            Members
          </Link>
        </div>
      </div>
    </div>
  );
}
