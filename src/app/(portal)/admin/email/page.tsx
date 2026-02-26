import Link from "next/link";

import { BroadcastComposer } from "@/components/admin/broadcast-composer";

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
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <h1 className="font-bold text-2xl">Email Broadcasts</h1>
        <div className="flex gap-2">
          <Link href="/admin/email/templates" className="btn btn-outline">
            View Templates
          </Link>
          <Link href="/admin/email/history" className="btn btn-outline">
            View History
          </Link>
        </div>
      </div>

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
