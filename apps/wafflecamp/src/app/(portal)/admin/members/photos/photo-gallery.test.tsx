import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { PlayaosBackendProvider } from "@/lib/playaos/backend-context";

const mocks = vi.hoisted(() => ({ realtime: vi.fn(), fetch: vi.fn(), refresh: vi.fn(), legacy: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/hooks/use-realtime-channel", () => ({ useRealtimeChannel: mocks.realtime }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => {
    mocks.legacy();
    return {
      auth: { getSession: async () => ({ data: { session: { access_token: "member-token" } }, error: null }) },
    };
  },
}));

import { MemberPhotoGallery, type PhotoExportJob } from "./photo-gallery";

const job: PhotoExportJob = {
  id: "job",
  status: "processing",
  totalMembers: 1,
  photosExported: 0,
  missingPhotos: 0,
  failedPhotos: 0,
  fileName: null,
  errorMessage: null,
  createdAt: "2026-01-01",
  startedAt: null,
  completedAt: null,
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal("fetch", mocks.fetch);
});
afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("polls server gallery data every 15 seconds and adopts completed jobs without legacy access", async () => {
  const props = {
    members: [],
    filters: { role: "all", status: "all", attending: "all" as const, q: "" },
    initialJobs: [job],
    currentUserId: "admin",
    apiBackend: true,
  };
  const { rerender, unmount } = render(<MemberPhotoGallery {...props} />);
  expect(mocks.realtime).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15000);
  });
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
  expect(mocks.fetch).not.toHaveBeenCalled();
  rerender(<MemberPhotoGallery {...props} initialJobs={[{ ...job, status: "completed", photosExported: 1 }]} />);
  expect(screen.getByText("completed")).toBeTruthy();
  unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15000);
  });
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
});
it("keeps the existing legacy realtime subscription by default", () => {
  render(
    <MemberPhotoGallery
      members={[]}
      filters={{ role: "all", status: "all", attending: "all", q: "" }}
      initialJobs={[job]}
      currentUserId="admin"
    />,
  );
  expect(mocks.realtime).toHaveBeenCalledWith(expect.objectContaining({ name: "photo-export-jobs" }));
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it("uses the server backend context even when the legacy prop is false", async () => {
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ jobId: "job2", status: "queued" }) });
  render(
    <PlayaosBackendProvider backend="playaos">
      <MemberPhotoGallery
        members={[
          {
            id: "m1",
            name: "Person",
            email: "person@example.test",
            role: "member",
            status: "active",
            attendanceResponse: "attending",
            storagePath: "photo.jpg",
            displayPhotoUrl: "https://camp.test/photo.jpg",
          },
        ]}
        filters={{ role: "all", status: "all", attending: "all", q: "" }}
        initialJobs={[]}
        currentUserId="admin"
        apiBackend={false}
      />
    </PlayaosBackendProvider>,
  );
  expect(mocks.realtime).not.toHaveBeenCalled();
  const button = screen.getByRole("button", { name: "Download all" });
  await act(async () => {
    fireEvent.click(button);
  });
  expect(mocks.legacy).not.toHaveBeenCalled();
  expect(mocks.fetch).toHaveBeenCalledWith(
    "/api/admin/members/photos/jobs",
    expect.objectContaining({ headers: { "Content-Type": "application/json" } }),
  );
});
