import Link from "next/link";
import { redirect } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { PageHeader } from "@/components/page-header";
import type { MemberPhotoFilters } from "@/lib/admin/member-photo-export";
import { ActionError } from "@/lib/errors/errors";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

import { MemberPhotoGallery } from "./photo-gallery";

interface SearchParams {
  role?: string;
  status?: string;
  attending?: "true" | "all";
  q?: string;
}

function normalizeFilters(searchParams: SearchParams): Required<Omit<MemberPhotoFilters, "q">> & { q: string } {
  return {
    role: searchParams.role || "all",
    status: searchParams.status || "all",
    attending: searchParams.attending === "all" ? "all" : "true",
    q: searchParams.q?.trim() || "",
  };
}

export default async function AdminMemberPhotosPage(props: { searchParams: Promise<SearchParams> }) {
  const searchParams = await props.searchParams;
  const filters = normalizeFilters(searchParams);
  const domains = await requirePlayaosAdmin();
  const member = await domains.session.getCurrentMember();
  if (!member) redirect("/login");
  let gallery: Awaited<ReturnType<typeof domains.photos.getGallery>>;
  try {
    gallery = await domains.photos.getGallery(filters, member.id);
  } catch (err) {
    // No single published event to scope the gallery/export to: say so instead of 500.
    if (err instanceof ActionError && err.code === "VALIDATION") {
      return (
        <div className="space-y-6">
          <PageHeader title="Member Photos" subtitle="Download individual profile photos or queue a ZIP export" />
          <div role="alert" className="alert alert-warning">
            <span>{err.message}</span>
          </div>
        </div>
      );
    }
    throw err;
  }
  const { members: galleryMembers, jobs: initialJobs } = gallery;

  return (
    <div className="space-y-6">
      <Link href="/admin/members" className="btn btn-ghost btn-sm gap-2">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Members
      </Link>

      <PageHeader title="Member Photos" subtitle="Download individual profile photos or queue a ZIP export" />

      <form className="card bg-base-100 shadow">
        <div className="card-body grid grid-cols-1 gap-4 sm:flex sm:flex-wrap sm:items-end">
          <label className="fieldset">
            <span className="fieldset-legend">Search</span>
            <input
              type="search"
              name="q"
              defaultValue={filters.q}
              className="input input-bordered w-full bg-base-200 sm:w-72"
              placeholder="Name or email"
            />
          </label>
          <label className="fieldset">
            <span className="fieldset-legend">Role</span>
            <select
              name="role"
              defaultValue={filters.role ?? "all"}
              className="select select-bordered w-full bg-base-200 sm:w-36"
            >
              <option value="all">All</option>
              <option value="member">Members</option>
              <option value="admin">Admins</option>
              <option value="super_admin">Super admins</option>
            </select>
          </label>
          <label className="fieldset">
            <span className="fieldset-legend">Status</span>
            <select
              name="status"
              defaultValue={filters.status ?? "all"}
              className="select select-bordered w-full bg-base-200 sm:w-36"
            >
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <label className="fieldset">
            <span className="fieldset-legend">Attendance</span>
            <select
              name="attending"
              defaultValue={filters.attending ?? "true"}
              className="select select-bordered w-full bg-base-200 sm:w-44"
            >
              <option value="true">Attending this year</option>
              <option value="all">All members</option>
            </select>
          </label>
          <button type="submit" className="btn btn-primary">
            Apply
          </button>
        </div>
      </form>

      <MemberPhotoGallery
        members={galleryMembers}
        filters={filters}
        initialJobs={initialJobs}
        currentUserId={member.id}
        apiBackend={resolveBackend("photos") === "playaos"}
      />
    </div>
  );
}
