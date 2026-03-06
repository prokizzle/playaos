"use client";

import { useCallback, useMemo, useState } from "react";

import { LogIn, Users } from "lucide-react";

import { usePollCheckin } from "@/hooks/use-poll-checkin";

import { CheckinForm } from "./checkin-form";
import { CheckinHistory } from "./checkin-history";
import { PresenceList } from "./presence-list";
import type { CheckinHistoryEntry, PresenceMember } from "./types";

interface Member {
  id: string;
  name: string;
  email: string;
}

interface CheckinWrapperProps {
  initialPresence: PresenceMember[];
  members: Member[];
  history: CheckinHistoryEntry[];
}

export function CheckinWrapper({ initialPresence, members, history }: CheckinWrapperProps) {
  const [presence, setPresence] = useState<PresenceMember[]>(initialPresence);

  // Poll for checkin changes in the background
  usePollCheckin();

  const addCheckin = useCallback((entry: PresenceMember) => {
    setPresence((prev) => {
      if (prev.some((p) => p.checkinId === entry.checkinId)) return prev;
      return [entry, ...prev];
    });
  }, []);

  const removeCheckin = useCallback((checkinId: string) => {
    setPresence((prev) => prev.filter((p) => p.checkinId !== checkinId));
  }, []);

  const presentUserIds = useMemo(() => new Set(presence.map((p) => p.userId)), [presence]);

  return (
    <>
      {/* Headcount stat */}
      <div className="stats shadow">
        <div className="stat">
          <div className="stat-figure text-success">
            <Users className="h-8 w-8" />
          </div>
          <div className="stat-title">Currently In Camp</div>
          <div className="stat-value text-success">{presence.length}</div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Check-in form */}
        <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
          <div className="flex items-center gap-2 border-base-300 border-b p-4">
            <LogIn className="h-5 w-5 text-primary" />
            <h2 className="font-semibold text-lg">Check In</h2>
          </div>
          <div className="p-4">
            <CheckinForm members={members} presentUserIds={presentUserIds} onCheckedIn={addCheckin} />
          </div>
        </div>

        {/* Presence list */}
        <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
          <div className="flex items-center gap-2 border-base-300 border-b p-4">
            <Users className="h-5 w-5 text-success" />
            <h2 className="font-semibold text-lg">In Camp ({presence.length})</h2>
          </div>
          <PresenceList members={presence} onCheckedOut={removeCheckin} />
        </div>
      </div>

      {/* History */}
      <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
        <div className="border-base-300 border-b p-4">
          <h2 className="font-semibold text-lg">Recent Activity</h2>
        </div>
        <CheckinHistory entries={history} />
      </div>
    </>
  );
}
