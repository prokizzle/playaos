"use client";

import { Button } from "@playaos/ui-kit";

import { getRoleLabel, getStatusLabel } from "./member-status";
import type { AttendingFilter } from "./use-members-filters";

interface MembersFiltersProps {
  roles: string[];
  statuses: string[];
  role: string;
  status: string;
  attending: AttendingFilter;
  search: string;
  hasActiveFilters: boolean;
  onRoleChange: (v: string) => void;
  onStatusChange: (v: string) => void;
  onAttendingChange: (v: AttendingFilter) => void;
  onSearchChange: (v: string) => void;
  onReset: () => void;
}

export function MembersFilters({
  roles,
  statuses,
  role,
  status,
  attending,
  search,
  hasActiveFilters,
  onRoleChange,
  onStatusChange,
  onAttendingChange,
  onSearchChange,
  onReset,
}: MembersFiltersProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:gap-4">
      <fieldset className="fieldset">
        <label className="fieldset-legend sr-only" htmlFor="search">
          Search
        </label>
        <input
          id="search"
          type="text"
          placeholder="Search name or email..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="input input-bordered w-full bg-base-200 sm:w-48"
        />
      </fieldset>
      <div className="grid grid-cols-2 gap-3 sm:contents">
        <fieldset className="fieldset">
          <label className="fieldset-legend sr-only" htmlFor="filter-role">
            Role
          </label>
          <select
            id="filter-role"
            value={role}
            onChange={(e) => onRoleChange(e.target.value)}
            className="select select-bordered w-full bg-base-200 sm:w-36"
          >
            <option value="all">All Roles</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {getRoleLabel(r)}
              </option>
            ))}
          </select>
        </fieldset>
        <fieldset className="fieldset">
          <label className="fieldset-legend sr-only" htmlFor="filter-status">
            Status
          </label>
          <select
            id="filter-status"
            value={status}
            onChange={(e) => onStatusChange(e.target.value)}
            className="select select-bordered w-full bg-base-200 sm:w-36"
          >
            <option value="all">All Statuses</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {getStatusLabel(s)}
              </option>
            ))}
          </select>
        </fieldset>
        <fieldset className="fieldset">
          <label className="fieldset-legend sr-only" htmlFor="filter-attending">
            Attending
          </label>
          <select
            id="filter-attending"
            value={attending}
            onChange={(e) => onAttendingChange(e.target.value as AttendingFilter)}
            className="select select-bordered w-full bg-base-200 sm:w-44"
          >
            <option value="all">All Members</option>
            <option value="true">This Year&apos;s Attendees</option>
          </select>
        </fieldset>
      </div>
      {hasActiveFilters && (
        <Button variant="outline" onClick={onReset}>
          Clear
        </Button>
      )}
    </div>
  );
}
