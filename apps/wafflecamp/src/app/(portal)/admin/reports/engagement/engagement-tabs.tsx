"use client";

import { useMemo, useState } from "react";

import Link from "next/link";

import { ExternalLink } from "lucide-react";

import { getStatusLabel } from "@/app/(portal)/admin/members/member-badges";

interface EngagementMember {
  user_id: string;
  name: string;
  email: string | null;
  member_status: string;
  attendance_response: string | null;
  has_logged_in: boolean;
  has_paid_base_dues: boolean;
}

interface EngagementTabsProps {
  members: EngagementMember[];
}

type Tab = "never_logged_in" | "no_rsvp" | "undecided" | "not_attending";

function filterBySearch(members: EngagementMember[], search: string): EngagementMember[] {
  if (!search) return members;
  const q = search.toLowerCase();
  return members.filter((m) => m.name.toLowerCase().includes(q) || (m.email ?? "").toLowerCase().includes(q));
}

export function EngagementTabs({ members }: EngagementTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("never_logged_in");
  const [search, setSearch] = useState("");

  const neverLoggedIn = useMemo(() => members.filter((m) => !m.has_logged_in), [members]);
  const noRsvp = useMemo(() => members.filter((m) => m.has_logged_in && m.attendance_response === null), [members]);
  const undecided = useMemo(() => members.filter((m) => m.attendance_response === "undecided"), [members]);
  const notAttending = useMemo(() => members.filter((m) => m.attendance_response === "not_attending"), [members]);

  const filtered = useMemo(() => {
    const source =
      activeTab === "never_logged_in"
        ? neverLoggedIn
        : activeTab === "no_rsvp"
          ? noRsvp
          : activeTab === "undecided"
            ? undecided
            : notAttending;
    return filterBySearch(source, search);
  }, [activeTab, neverLoggedIn, noRsvp, undecided, notAttending, search]);

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "never_logged_in", label: "Never Logged In", count: neverLoggedIn.length },
    { key: "no_rsvp", label: "No RSVP", count: noRsvp.length },
    { key: "undecided", label: "Undecided", count: undecided.length },
    { key: "not_attending", label: "Not Attending", count: notAttending.length },
  ];

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b pb-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div role="tablist" className="tabs tabs-bordered">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                aria-controls={`tabpanel-${tab.key}`}
                className={`tab gap-1.5 ${activeTab === tab.key ? "tab-active" : ""}`}
                onClick={() => {
                  setActiveTab(tab.key);
                  setSearch("");
                }}
              >
                {tab.label}
                <span className="badge badge-sm">{tab.count}</span>
              </button>
            ))}
          </div>
          <div className="pb-3">
            <label className="sr-only" htmlFor="engagement-search">
              Search
            </label>
            <input
              id="engagement-search"
              type="text"
              placeholder="Search name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input input-bordered input-sm w-full bg-base-200 sm:w-48"
            />
          </div>
        </div>
      </div>

      <div className="card-body" role="tabpanel" id={`tabpanel-${activeTab}`}>
        {filtered.length === 0 ? (
          <p className="py-4 text-center text-base-content/60">
            {search ? "No members match your search." : "No members in this category."}
          </p>
        ) : (
          <div className="max-h-96 overflow-auto">
            <table className="table-sm table">
              <thead className="sticky top-0 bg-base-100">
                <tr>
                  <th>Name</th>
                  <th className="hidden sm:table-cell">Email</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((m) => (
                  <tr key={m.user_id}>
                    <td>
                      <div className="font-medium">{m.name}</div>
                      {m.email && <div className="text-base-content/50 text-xs sm:hidden">{m.email}</div>}
                    </td>
                    <td className="hidden sm:table-cell">
                      {m.email ? (
                        <span className="text-sm">{m.email}</span>
                      ) : (
                        <span className="text-base-content/40 text-sm italic">No email</span>
                      )}
                    </td>
                    <td>
                      <span className="badge badge-ghost badge-sm">{getStatusLabel(m.member_status)}</span>
                    </td>
                    <td>
                      {m.email && (
                        <Link
                          href={`/admin/members?search=${encodeURIComponent(m.email)}`}
                          className="btn btn-ghost btn-xs"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span className="sr-only">View in Members</span>
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
