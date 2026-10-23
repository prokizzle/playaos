import Link from "next/link";

import { ShieldOff } from "lucide-react";

export default function PortalForbidden() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center p-4 text-center">
      <div className="max-w-md space-y-8">
        <div className="space-y-4">
          <div className="flex justify-center">
            <div className="rounded-full bg-error/10 p-6 text-error">
              <ShieldOff className="h-16 w-16" />
            </div>
          </div>
          <h1 className="font-bold text-5xl">403</h1>
          <h2 className="font-semibold text-2xl uppercase tracking-widest">Wrong Camp, Friend</h2>
          <p className="text-base-content/60">
            You wandered into a restricted area. This part of camp is above your permission level &mdash; no amount of
            radical self-reliance will get you through this gate.
          </p>
        </div>

        <div className="flex justify-center gap-3">
          <Link href="/member/dashboard" className="btn btn-primary">
            Back to Your Camp
          </Link>
        </div>

        <div className="text-base-content/40 text-xs italic">
          &ldquo;The Playa provides... just not this clearance level.&rdquo;
        </div>
      </div>
    </div>
  );
}
