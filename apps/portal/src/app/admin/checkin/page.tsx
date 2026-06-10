import { Suspense } from "react";

import { requireAdminContext } from "@playa-os/portal-auth/context";

import { PageSkeleton } from "@/components/skeletons";

import { CheckinContent } from "./checkin-content";

export default async function CheckinPage() {
  const { orgId } = await requireAdminContext();

  return (
    <div className="space-y-6">
      <Suspense fallback={<PageSkeleton />}>
        <CheckinContent orgId={orgId} />
      </Suspense>
    </div>
  );
}
