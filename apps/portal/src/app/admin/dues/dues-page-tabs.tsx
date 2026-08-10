"use client";

import { useMemo, useState } from "react";

import type {
  AttendanceSegment,
  DuesEngagementFunnelData,
} from "@playa-os/portal-data/queries/dues-attendance-segments";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { DuesAttendanceStats } from "@playa-os/portal-ui/admin/dues-attendance-stats";
import { DuesEngagementFunnel } from "@playa-os/portal-ui/admin/dues-engagement-funnel";
import { StatCard } from "@playaos/ui-kit";
import { Caravan, DollarSign, HeartHandshake, Receipt, Search } from "lucide-react";

import type {
  DonorMember,
  DuesSummaryRow,
  DuesTypeMember,
  PaidBaseMember,
  RvMember,
  UnpaidBaseMember,
  UnpaidRvMember,
} from "./dues-page.types";
import { DuesPaidPanel } from "./dues-paid-panel";
import { DuesUnpaidPanel } from "./dues-unpaid-panel";
import { RevenueByType } from "./revenue-by-type";

type Tab = "overview" | "unpaid" | "paid";

interface DuesPageTabsProps {
  totalCollected: number;
  paidBaseDues: number;
  totalMembers: number;
  baseCollected: number;
  paidRvDues: number;
  totalRvOwners: number;
  rvCollected: number;
  donationCollected: number;
  donorCount: number;
  attendanceSegments: AttendanceSegment[];
  engagementFunnel: DuesEngagementFunnelData;
  summary: DuesSummaryRow[];
  membersByDuesType: Record<string, DuesTypeMember[]>;
  unpaidBase: UnpaidBaseMember[];
  unpaidRv: UnpaidRvMember[];
  paidBase: PaidBaseMember[];
  donors: DonorMember[];
  rvMembers: RvMember[];
  actions: {
    sendNudge: (userId: string) => Promise<Result<void>>;
    sendBulkNudge: (userIds: string[]) => Promise<Result<{ sent: number; failed: number }>>;
  };
}

function matchesSearch(query: string, name: string, email: string | null): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return name.toLowerCase().includes(q) || (email?.toLowerCase().includes(q) ?? false);
}

export function DuesPageTabs(props: DuesPageTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [search, setSearch] = useState("");

  const selectTab = (tab: Tab) => {
    setActiveTab(tab);
    setSearch("");
  };

  const filteredUnpaidBase = useMemo(
    () => props.unpaidBase.filter((m) => matchesSearch(search, m.name, m.email)),
    [props.unpaidBase, search],
  );
  const filteredUnpaidRv = useMemo(
    () => props.unpaidRv.filter((m) => matchesSearch(search, m.name, m.email)),
    [props.unpaidRv, search],
  );
  const filteredPaidBase = useMemo(
    () => props.paidBase.filter((m) => matchesSearch(search, m.name, m.email)),
    [props.paidBase, search],
  );
  const filteredDonors = useMemo(
    () => props.donors.filter((m) => matchesSearch(search, m.name, m.email)),
    [props.donors, search],
  );
  const filteredDonationCollected = useMemo(
    () => filteredDonors.reduce((sum, donor) => sum + donor.totalDonations, 0),
    [filteredDonors],
  );
  const filteredRvMembers = useMemo(
    () => props.rvMembers.filter((m) => matchesSearch(search, m.name, m.email)),
    [props.rvMembers, search],
  );

  return (
    <div>
      <div role="tablist" className="tabs tabs-bordered tabs-sm sm:tabs-md mb-4">
        <button
          type="button"
          role="tab"
          id="tab-overview"
          aria-selected={activeTab === "overview"}
          aria-controls="panel-overview"
          tabIndex={activeTab === "overview" ? 0 : -1}
          className={`tab ${activeTab === "overview" ? "tab-active" : ""}`}
          onClick={() => selectTab("overview")}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          id="tab-unpaid"
          aria-selected={activeTab === "unpaid"}
          aria-controls="panel-unpaid"
          tabIndex={activeTab === "unpaid" ? 0 : -1}
          className={`tab gap-2 ${activeTab === "unpaid" ? "tab-active" : ""}`}
          onClick={() => selectTab("unpaid")}
        >
          Unpaid
          {props.unpaidBase.length > 0 && (
            <span className="badge badge-warning badge-sm">{props.unpaidBase.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          id="tab-paid"
          aria-selected={activeTab === "paid"}
          aria-controls="panel-paid"
          tabIndex={activeTab === "paid" ? 0 : -1}
          className={`tab gap-2 ${activeTab === "paid" ? "tab-active" : ""}`}
          onClick={() => selectTab("paid")}
        >
          Paid
          {props.paidBase.length > 0 && <span className="badge badge-success badge-sm">{props.paidBase.length}</span>}
        </button>
      </div>

      {activeTab !== "overview" && (
        <label className="input input-bordered mb-6 flex items-center gap-2">
          <Search className="h-4 w-4 shrink-0 opacity-50" aria-hidden />
          <input
            type="search"
            className="grow"
            placeholder="Search members by name or email"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search members by name or email"
          />
        </label>
      )}

      {activeTab === "overview" && (
        <div id="panel-overview" role="tabpanel" aria-labelledby="tab-overview" className="space-y-6">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <StatCard
              icon={DollarSign}
              label="Total Collected"
              value={`$${props.totalCollected.toLocaleString()}`}
              sub="All dues and donations"
              variant="success"
            />
            <StatCard
              icon={Receipt}
              label="Base Dues"
              value={`${props.paidBaseDues}/${props.totalMembers}`}
              sub={`$${props.baseCollected.toLocaleString()} collected`}
              variant={props.paidBaseDues === props.totalMembers && props.totalMembers > 0 ? "success" : "default"}
            />
            <StatCard
              icon={Caravan}
              label="RV/Trailer Add-ons"
              value={`${props.paidRvDues}/${props.totalRvOwners}`}
              sub={`$${props.rvCollected.toLocaleString()} collected`}
              variant={
                props.totalRvOwners === 0 ? "default" : props.paidRvDues === props.totalRvOwners ? "success" : "warning"
              }
            />
            <StatCard
              icon={HeartHandshake}
              label="Donations"
              value={`$${props.donationCollected.toLocaleString()}`}
              sub={`${props.donorCount} donating members`}
              variant={props.donorCount > 0 ? "success" : "default"}
            />
          </div>

          <DuesAttendanceStats segments={props.attendanceSegments} />
          <DuesEngagementFunnel funnel={props.engagementFunnel} />
          <RevenueByType summary={props.summary} membersByDuesType={props.membersByDuesType} />
        </div>
      )}

      {activeTab === "unpaid" && (
        <div id="panel-unpaid" role="tabpanel" aria-labelledby="tab-unpaid">
          <DuesUnpaidPanel unpaidBase={filteredUnpaidBase} unpaidRv={filteredUnpaidRv} actions={props.actions} />
        </div>
      )}

      {activeTab === "paid" && (
        <div id="panel-paid" role="tabpanel" aria-labelledby="tab-paid">
          <DuesPaidPanel
            paidBase={filteredPaidBase}
            donors={filteredDonors}
            rvMembers={filteredRvMembers}
            donationCollected={filteredDonationCollected}
          />
        </div>
      )}
    </div>
  );
}
