"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Users } from "lucide-react";

import { SectionCard } from "@/components/ui/section-card";
import { useRealtimeCheckin } from "@/hooks/use-realtime-checkin";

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
  const [hasNewCheckins, setHasNewCheckins] = useState(false);

  // Subscribe to checkin changes. Raw Realtime rows don't include enriched PresenceMember
  // fields (name, email, etc.), so we use the signal to notify rather than as a data source.
  const realtimeSignal = useRealtimeCheckin({ initialData: [] });
  const prevRealtimeLengthRef = useRef(0);

  useEffect(() => {
    if (realtimeSignal.length > prevRealtimeLengthRef.current) {
      prevRealtimeLengthRef.current = realtimeSignal.length;
      setHasNewCheckins(true);
    }
  }, [realtimeSignal.length]);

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
      {/* New-checkin notification banner */}
      {hasNewCheckins && (
        <div role="alert" className="alert alert-info">
          <span>New check-in activity — refresh to see updates.</span>
        </div>
      )}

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
        <SectionCard title="Check In">
          <CheckinForm members={members} presentUserIds={presentUserIds} onCheckedIn={addCheckin} />
        </SectionCard>

        {/* Presence list */}
        <SectionCard title={`In Camp (${presence.length})`} noPadding>
          <PresenceList members={presence} onCheckedOut={removeCheckin} />
        </SectionCard>
      </div>

      {/* History */}
      <SectionCard title="Recent Activity" noPadding>
        <CheckinHistory entries={history} />
      </SectionCard>
    </>
  );
}
