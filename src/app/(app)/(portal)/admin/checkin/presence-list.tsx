"use client";

import { useTransition } from "react";

import { LogOut } from "lucide-react";

import { checkOut } from "./actions";
import { CHECKIN_TYPE_LABELS, type CheckinType, type PresenceMember } from "./types";

interface PresenceListProps {
  members: PresenceMember[];
  onCheckedOut: (checkinId: string) => void;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function PresenceRow({ member, onCheckedOut }: { member: PresenceMember; onCheckedOut: (id: string) => void }) {
  const [isPending, startTransition] = useTransition();

  function handleCheckOut() {
    startTransition(async () => {
      const result = await checkOut(member.checkinId);
      if (result.success) {
        onCheckedOut(member.checkinId);
      }
    });
  }

  return (
    <div className="flex items-center gap-3 border-base-200 border-b p-3 last:border-b-0">
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-success/10 font-bold text-success">
        {member.name.charAt(0)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-medium">{member.name}</div>
        <div className="flex flex-wrap items-center gap-2 text-base-content/60 text-xs">
          <span>In since {formatTime(member.checkedInAt)}</span>
          {member.type && (
            <span className="badge badge-ghost badge-xs">
              {CHECKIN_TYPE_LABELS[member.type as CheckinType] ?? member.type}
            </span>
          )}
        </div>
      </div>
      <button
        type="button"
        className="btn btn-outline btn-error btn-sm gap-1"
        onClick={handleCheckOut}
        disabled={isPending}
      >
        {isPending ? <span className="loading loading-spinner loading-xs" /> : <LogOut className="h-4 w-4" />}
        Out
      </button>
    </div>
  );
}

export function PresenceList({ members, onCheckedOut }: PresenceListProps) {
  if (members.length === 0) {
    return <div className="py-8 text-center text-base-content/60">No one is currently checked in</div>;
  }

  return (
    <div>
      {members.map((member) => (
        <PresenceRow key={member.checkinId} member={member} onCheckedOut={onCheckedOut} />
      ))}
    </div>
  );
}
