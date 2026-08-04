"use client";

import type { JSX } from "react";

import { getCapabilityBadges, getDietaryBadges } from "@playa-os/portal-data/shifts/utils";
import { Button } from "@playaos/ui-kit";
import { Calendar, Home, Search, UserPlus } from "lucide-react";

import type { Member } from "./types";

export interface AssignMemberTabProps {
  isLoading: boolean;
  members: Member[];
  sheltersCount: number;
  filteredMembers: Member[];
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  showOnlyAvailable: boolean;
  setShowOnlyAvailable: (v: boolean) => void;
  dietaryFilter: "all" | "vegan" | "vegetarian" | "gluten-free";
  setDietaryFilter: (v: "all" | "vegan" | "vegetarian" | "gluten-free") => void;
  capabilityFilter: "all" | "lead" | "grill_master" | "batter_maker" | "dj";
  setCapabilityFilter: (v: "all" | "lead" | "grill_master" | "batter_maker" | "dj") => void;
  groupedMembers: { shelterName: string | null; members: Member[] }[];
  getMemberAvailabilityStatus: (member: Member) => { available: boolean; reason?: string };
  isPending: boolean;
  assigningId: string | null;
  onAssign: (memberId: string) => void;
}

export function AssignMemberTab({
  isLoading,
  members,
  sheltersCount,
  filteredMembers,
  searchQuery,
  setSearchQuery,
  showOnlyAvailable,
  setShowOnlyAvailable,
  dietaryFilter,
  setDietaryFilter,
  capabilityFilter,
  setCapabilityFilter,
  groupedMembers,
  getMemberAvailabilityStatus,
  isPending,
  assigningId,
  onAssign,
}: AssignMemberTabProps): JSX.Element {
  return (
    <>
      {/* Search and Filter */}
      <div className="mb-4 space-y-3">
        <div className="relative">
          <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-base-content/40" />
          <input
            type="text"
            placeholder="Search members..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="input input-bordered w-full pl-10"
          />
        </div>

        <div className="flex items-center gap-4">
          <label className="flex flex-1 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={showOnlyAvailable}
              onChange={(e) => setShowOnlyAvailable(e.target.checked)}
              className="checkbox checkbox-sm checkbox-primary"
            />
            <Calendar className="h-4 w-4" />
            <span className="text-sm">Who is Here?</span>
          </label>

          {/* Dietary Filter per NotebookLM */}
          <select
            className="select select-bordered select-sm"
            value={dietaryFilter}
            onChange={(e) => setDietaryFilter(e.target.value as typeof dietaryFilter)}
          >
            <option value="all">All Diets</option>
            <option value="vegan">Vegan</option>
            <option value="vegetarian">Vegetarian</option>
            <option value="gluten-free">Gluten-Free</option>
          </select>

          {/* Role Capability Filter per NotebookLM */}
          <select
            className="select select-bordered select-sm"
            value={capabilityFilter}
            onChange={(e) => setCapabilityFilter(e.target.value as typeof capabilityFilter)}
          >
            <option value="all">All Roles</option>
            <option value="lead">Lead</option>
            <option value="grill_master">Grill Master</option>
            <option value="batter_maker">Batter Maker</option>
            <option value="dj">DJ</option>
          </select>
        </div>
      </div>

      {/* Member List — grouped by shelter */}
      <div className="max-h-64 overflow-y-auto">
        {isLoading ? (
          <div className="flex justify-center py-8">
            <span className="loading loading-spinner loading-md" />
          </div>
        ) : filteredMembers.length === 0 ? (
          <p className="py-8 text-center text-base-content/60">
            {searchQuery ? "No members match your search" : "No available members for this date"}
          </p>
        ) : (
          <div className="space-y-3">
            {groupedMembers.map((group) => (
              <div key={group.shelterName ?? "__none__"}>
                {/* Shelter group header — only show when we have shelter data */}
                {sheltersCount > 0 && (
                  <div className="sticky top-0 z-10 flex items-center gap-2 bg-base-100 px-1 py-1.5">
                    <Home className="h-3.5 w-3.5 text-base-content/40" />
                    <span className="font-medium text-base-content/70 text-xs">
                      {group.shelterName ?? "No Shelter"}
                    </span>
                    <span className="text-base-content/40 text-xs">({group.members.length})</span>
                  </div>
                )}
                <ul className="space-y-1">
                  {group.members.map((member) => {
                    const status = getMemberAvailabilityStatus(member);
                    return (
                      <li
                        key={member.id}
                        className={`flex items-center justify-between rounded-lg p-3 ${
                          status.available ? "bg-base-200 hover:bg-base-300" : "bg-base-200/50"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className={`font-medium ${!status.available ? "text-base-content/50" : ""}`}>
                              {member.name}
                            </p>
                            {/* Dietary badges */}
                            {getDietaryBadges(member.dietary_restrictions ?? null).map((badge) => (
                              <span key={badge.label} className="badge badge-info badge-xs">
                                {badge.label}
                              </span>
                            ))}
                            {/* Capability badges */}
                            {getCapabilityBadges(member.shift_capabilities ?? null).map((badge) => (
                              <span key={badge.capability} className="badge badge-secondary badge-xs">
                                {badge.label}
                              </span>
                            ))}
                          </div>
                          {!status.available && status.reason && (
                            <p className="text-warning text-xs">{status.reason}</p>
                          )}
                          {member.arrival_date && member.departure_date && status.available && (
                            <p className="text-base-content/50 text-xs">
                              {member.arrival_date} → {member.departure_date}
                            </p>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          className="gap-1"
                          onClick={() => onAssign(member.id)}
                          disabled={!status.available || isPending}
                        >
                          {isPending && assigningId === member.id ? (
                            <span className="loading loading-spinner loading-sm" />
                          ) : (
                            <UserPlus className="h-4 w-4" />
                          )}
                          Assign
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Stats */}
      {!isLoading && members.length > 0 && (
        <p className="mt-3 text-base-content/50 text-xs">
          Showing {filteredMembers.length} of {members.length} members
        </p>
      )}
    </>
  );
}
