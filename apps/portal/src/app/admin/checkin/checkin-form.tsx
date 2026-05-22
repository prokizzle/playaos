"use client";

import { useState, useTransition } from "react";

import { LogIn } from "lucide-react";

import { checkIn } from "./actions";
import { CHECKIN_TYPE_LABELS, type CheckinType, type PresenceMember } from "./types";

interface Member {
  id: string;
  name: string;
  email: string;
}

interface CheckinFormProps {
  members: Member[];
  presentUserIds: Set<string>;
  onCheckedIn: (entry: PresenceMember) => void;
}

export function CheckinForm({ members, presentUserIds, onCheckedIn }: CheckinFormProps) {
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [type, setType] = useState<CheckinType>("general");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const availableMembers = members.filter(
    (m) =>
      !presentUserIds.has(m.id) &&
      (search === "" ||
        m.name.toLowerCase().includes(search.toLowerCase()) ||
        m.email.toLowerCase().includes(search.toLowerCase())),
  );

  function handleSelectMember(member: Member) {
    setSelectedMember(member);
    setSearch("");
  }

  function handleSubmit() {
    if (!selectedMember) return;
    setError(null);

    const member = selectedMember;
    const checkinType = type;
    const checkinNotes = notes;

    startTransition(async () => {
      const result = await checkIn(member.id, checkinType, checkinNotes);
      if (result.success) {
        // Use the real checkinId + checkedInAt returned by the server so
        // optimistic state matches the DB row — checkOut() must be able to
        // resolve this id later.
        onCheckedIn({
          checkinId: result.data.checkinId,
          userId: member.id,
          name: member.name,
          email: member.email,
          type: checkinType,
          checkedInAt: result.data.checkedInAt ?? new Date().toISOString(),
          notes: checkinNotes || null,
        });
        setSelectedMember(null);
        setType("general");
        setNotes("");
      } else {
        setError(result.error || "Failed to check in");
      }
    });
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="alert alert-error alert-sm">
          <span>{error}</span>
        </div>
      )}

      {/* Member search/select */}
      {!selectedMember ? (
        <div className="space-y-2">
          <label htmlFor="checkin-member-search" className="sr-only">
            Search member by name or email
          </label>
          <input
            id="checkin-member-search"
            type="text"
            placeholder="Search member by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input input-bordered w-full bg-base-200 text-lg"
          />
          {search.length > 0 && (
            <div className="max-h-60 overflow-y-auto rounded-lg border border-base-300">
              {availableMembers.length === 0 ? (
                <div className="p-4 text-center text-base-content/60">No matching members</div>
              ) : (
                availableMembers.slice(0, 10).map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    className="flex w-full items-center gap-3 p-3 text-left transition-colors hover:bg-base-200"
                    onClick={() => handleSelectMember(member)}
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 font-bold text-primary">
                      {member.name.charAt(0)}
                    </div>
                    <div>
                      <div className="font-medium">{member.name}</div>
                      <div className="text-base-content/60 text-sm">{member.email}</div>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-lg bg-base-200 p-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 font-bold text-primary">
            {selectedMember.name.charAt(0)}
          </div>
          <div className="flex-1">
            <div className="font-medium">{selectedMember.name}</div>
            <div className="text-base-content/60 text-sm">{selectedMember.email}</div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedMember(null)}>
            Change
          </button>
        </div>
      )}

      {/* Type + Notes (only when member selected) */}
      {selectedMember && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {(Object.entries(CHECKIN_TYPE_LABELS) as [CheckinType, string][]).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`btn btn-sm ${type === value ? "btn-primary" : "btn-outline"}`}
                onClick={() => setType(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <label htmlFor="checkin-notes" className="sr-only">
            Check-in notes
          </label>
          <input
            id="checkin-notes"
            type="text"
            placeholder="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="input input-bordered w-full bg-base-200"
          />

          <button
            type="button"
            className="btn btn-primary btn-lg w-full gap-2"
            onClick={handleSubmit}
            disabled={isPending}
          >
            {isPending ? <span className="loading loading-spinner" /> : <LogIn className="h-5 w-5" />}
            Check In {selectedMember.name.split(" ")[0]}
          </button>
        </>
      )}
    </div>
  );
}
