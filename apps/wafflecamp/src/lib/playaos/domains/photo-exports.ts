import type { PlayaOSClient } from "@playaos/api-client";

import { sanitizePhotoExportFilename } from "@/lib/admin/photo-export-download";
import { isValidAttendanceResponse } from "@/lib/contracts/attendance";
import { ActionError } from "@/lib/errors/errors";

import type { PlayaosBackend } from "../flag";
export interface PhotoExportFilters {
  role: "all" | "admin" | "member" | "super_admin";
  status: "all" | "active" | "inactive";
  attending: "true" | "all";
  q: string;
}
type Legacy = typeof import("./photo-exports-legacy");

export const SELECT_EXPORT_EVENT =
  "Select an event to export photos for. Exports need exactly one published event, and none could be chosen automatically.";

/**
 * Photo exports are scoped to one event. This flow has no event selector yet, so the
 * camp's single published event is used. With none or several, fail closed rather than guess.
 */
async function resolveExportEventId(client: PlayaOSClient): Promise<string> {
  const events = await client.events.list({ status: "published" });
  if (events.length !== 1) throw new ActionError(SELECT_EXPORT_EVENT, "VALIDATION");
  return events[0].id;
}
export interface PhotoExportOperations {
  getGallery: Legacy["getGallery"];
  createExport: Legacy["createExport"];
  getExport: Legacy["getExport"];
  downloadExportUrl: Legacy["downloadExportUrl"];
  downloadExport: Legacy["downloadExport"];
}
export function buildPhotoExportOperations(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend,
): PhotoExportOperations {
  return {
    async getGallery(filters, actorId) {
      if (backend === "legacy") return (await import("./photo-exports-legacy")).getGallery(filters, actorId);
      const client = getClient();
      // Same resolved event as createExport, so the gallery and the ZIP list the same people.
      const eventId = await resolveExportEventId(client);
      const members = [];
      let offset = 0;
      for (;;) {
        const page = await client.members.list({
          roles: filters.role && filters.role !== "all" ? filters.role : "member,admin,super_admin",
          statuses: filters.status && filters.status !== "all" ? filters.status : "active,inactive",
          eventId,
          attending: filters.attending === "true" ? "true" : undefined,
          q: filters.q || undefined,
          sortBy: "name",
          sortOrder: "asc",
          limit: 100,
          offset,
        });
        members.push(...page.data);
        offset += page.data.length;
        if (page.data.length < 100 || offset >= page.total) break;
      }
      const jobs = await client.photoExports.list();
      return {
        members: members.map((member) => ({
          id: member.id,
          name: member.name,
          email: member.email,
          role: member.role,
          status: member.status,
          attendanceResponse:
            member.attendanceResponse && isValidAttendanceResponse(member.attendanceResponse)
              ? member.attendanceResponse
              : null,
          storagePath: member.profilePhotoPath ?? null,
          displayPhotoUrl: member.profilePhotoPath ?? null,
        })),
        jobs: jobs.slice(0, 5).map((job) => ({
          id: job.id,
          status: job.status,
          totalMembers: job.totalMembers,
          photosExported: job.photosIncluded,
          missingPhotos: job.photosMissing,
          failedPhotos: job.photosFailed,
          fileName: job.fileName,
          errorMessage: job.errorMessage,
          createdAt: job.createdAt,
          startedAt: job.startedAt ?? null,
          completedAt: job.completedAt,
        })),
      };
    },
    async createExport(filters, actorId) {
      if (backend === "legacy") return (await import("./photo-exports-legacy")).createExport(filters, actorId);
      const client = getClient();
      const job = await client.photoExports.create({
        eventId: await resolveExportEventId(client),
        role: filters.role,
        status: filters.status,
        attending: filters.attending,
        search: filters.q,
      });
      return { jobId: job.id, status: job.status, createdAt: job.createdAt };
    },
    async getExport(jobId, actorId) {
      if (backend === "legacy") return (await import("./photo-exports-legacy")).getExport(jobId, actorId);
      const job = await getClient().photoExports.get(jobId);
      return {
        id: job.id,
        status: job.status,
        totalMembers: job.totalMembers,
        photosExported: job.photosIncluded,
        missingPhotos: job.photosMissing,
        failedPhotos: job.photosFailed,
        fileName: job.fileName,
        errorMessage: job.errorMessage,
        createdAt: job.createdAt,
        startedAt: job.startedAt ?? null,
        completedAt: job.completedAt,
      };
    },
    async downloadExportUrl(jobId, actorId) {
      if (backend === "legacy") return (await import("./photo-exports-legacy")).downloadExportUrl(jobId, actorId);
      const result = await getClient().photoExports.downloadUrl(jobId);
      return {
        url: result.url,
        filename: sanitizePhotoExportFilename(result.fileName ?? `member-photos-${jobId}.zip`),
        expiresIn: 300,
      };
    },
    async downloadExport(jobId, actorId) {
      if (backend === "legacy") return (await import("./photo-exports-legacy")).downloadExport(jobId, actorId);
      const target = await this.downloadExportUrl(jobId, actorId);
      const response = await fetch(target.url, { cache: "no-store" });
      if (!response.ok) throw new ActionError("Failed to download photo export", "DATABASE");
      return { file: await response.blob(), filename: target.filename };
    },
  };
}
