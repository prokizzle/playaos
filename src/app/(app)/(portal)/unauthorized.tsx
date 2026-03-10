import Link from "next/link";

import { LogIn } from "lucide-react";

export default function PortalUnauthorized() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center p-4 text-center">
      <div className="max-w-md space-y-8">
        <div className="space-y-4">
          <div className="flex justify-center">
            <div className="rounded-full bg-warning/10 p-6 text-warning">
              <LogIn className="h-16 w-16" />
            </div>
          </div>
          <h1 className="font-bold text-5xl">401</h1>
          <h2 className="font-semibold text-2xl uppercase tracking-widest">Who Goes There?</h2>
          <p className="text-base-content/60">
            We don&apos;t recognize you, stranger. Sign in with your camp account so we know you&apos;re one of us.
          </p>
        </div>

        <div className="flex justify-center gap-3">
          <Link href="/login" className="btn btn-primary">
            Sign In
          </Link>
        </div>

        <div className="text-base-content/40 text-xs italic">
          &ldquo;No spectators &mdash; participants only.&rdquo;
        </div>
      </div>
    </div>
  );
}
