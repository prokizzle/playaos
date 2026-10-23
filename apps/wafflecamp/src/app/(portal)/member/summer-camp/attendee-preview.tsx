"use client";

import { useState } from "react";

import Image from "next/image";

import { ChevronDown, ChevronUp } from "lucide-react";

import type { SummerCampAttendee } from "./types";

interface AttendeePreviewProps {
  attendees: SummerCampAttendee[];
}

export function AttendeePreview({ attendees }: AttendeePreviewProps) {
  const [expanded, setExpanded] = useState(false);
  const displayLimit = 8;

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <button
          type="button"
          className="flex w-full items-center justify-between"
          onClick={() => setExpanded(!expanded)}
        >
          <div className="flex items-center gap-3">
            {/* Avatar stack */}
            <div className="avatar-group -space-x-3">
              {attendees.slice(0, displayLimit).map((a) => (
                <div key={a.user_id} className="avatar placeholder border-base-100">
                  <div className="relative h-8 w-8 rounded-full bg-neutral text-neutral-content">
                    {a.profile.profile_photo_path ? (
                      <Image
                        src={a.profile.profile_photo_path}
                        alt={a.profile.name ?? ""}
                        fill
                        className="rounded-full object-cover"
                      />
                    ) : (
                      <span className="text-xs">{(a.profile.name ?? "?").charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                </div>
              ))}
              {attendees.length > displayLimit && (
                <div className="avatar placeholder border-base-100">
                  <div className="h-8 w-8 rounded-full bg-neutral text-neutral-content">
                    <span className="text-xs">+{attendees.length - displayLimit}</span>
                  </div>
                </div>
              )}
            </div>

            <span className="font-medium text-sm">
              {attendees.length} {attendees.length === 1 ? "member" : "members"} confirmed
            </span>
          </div>

          {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {expanded && (
          <div className="mt-4 grid gap-2">
            {attendees.map((a) => (
              <div key={a.user_id} className="flex items-center gap-2 text-sm">
                <div className="avatar placeholder">
                  <div className="relative h-6 w-6 rounded-full bg-neutral text-neutral-content">
                    {a.profile.profile_photo_path ? (
                      <Image
                        src={a.profile.profile_photo_path}
                        alt={a.profile.name ?? ""}
                        fill
                        className="rounded-full object-cover"
                      />
                    ) : (
                      <span className="text-xs">{(a.profile.name ?? "?").charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                </div>
                <span>{a.profile.name}</span>
                {a.profile.playa_name && <span className="text-base-content/50">({a.profile.playa_name})</span>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
