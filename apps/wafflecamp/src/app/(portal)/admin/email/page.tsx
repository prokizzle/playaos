import Link from "next/link";

import { BroadcastComposer } from "@/components/admin/broadcast-composer";
import { PageHeader } from "@/components/page-header";

import {
  getAvailableTags,
  getFilteredRecipients,
  getSegmentCounts,
  searchMembers,
  sendBroadcast,
  sendSegmentBroadcast,
} from "./actions";

export default function AdminEmailPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Email Broadcasts"
        actions={
          <>
            <Link href="/admin/email/templates" className="btn btn-outline">
              View Templates
            </Link>
            <Link href="/admin/email/delivery" className="btn btn-outline">
              Delivery
            </Link>
            <Link href="/admin/email/history" className="btn btn-outline">
              View History
            </Link>
          </>
        }
      />

      <BroadcastComposer
        actions={{
          getFilteredRecipients,
          sendBroadcast,
          getSegmentCounts,
          sendSegmentBroadcast,
          getAvailableTags,
          searchMembers,
        }}
      />
    </div>
  );
}
