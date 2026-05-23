"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useRealtimeCheckin } from "@playa-os/portal-infra/realtime/use-realtime-checkin";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { Users } from "lucide-react";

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
  orgId: string;
}

export function CheckinWrapper({ initialPresence, members, history, orgId }: CheckinWrapperProps) {
  const [presence, setPresence] = useState<PresenceMember[]>(initialPresence);
  const [hasNewCheckins, setHasNewCheckins] = useState(false);

  // Subscribe to checkin changes scoped to this org. Raw Realtime rows
  // don't include enriched PresenceMember fields (name, email, etc.), so
  // we use this as a signal — `maxBuffer: 1` caps the internal buffer so
  // long-lived admin sessions don't accumulate every INSERT row.
  // The hook returns a new array reference on any INSERT/UPDATE/DELETE
  // event (immutable setState), so a ref-change effect catches all three
  // event types — not just INSERTs that change the last id.
  const realtimeSignal = useRealtimeCheckin({ initialData: [], orgId, maxBuffer: 1 });
  const initialRealtimeRef = useRef(realtimeSignal);

  useEffect(() => {
    if (realtimeSignal !== initialRealtimeRef.current) {
      setHasNewCheckins(true);
    }
  }, [realtimeSignal]);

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
