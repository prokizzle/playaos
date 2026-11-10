// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { MemberProfileDetails } from "@playaos/api-client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProfileEditForm } from "./_components/ProfileEditForm";
import {
  loadMemberProfile,
  saveMemberProfile,
  saveMemberYearJoined,
  loadMemberOriginalPhoto,
  createMemberPhotoUpload,
  saveMemberPhoto,
} from "../actions";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("react-avatar-editor", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  return {
    default: forwardRef(function CropFixture(
      { image, onImageReady }: { image: File | string; onImageReady: () => void },
      ref,
    ) {
      useImperativeHandle(
        ref,
        () => ({
          getImageScaledToCanvas: () => {
            const canvas = document.createElement("canvas");
            canvas.toBlob = (callback) => callback(new Blob(["avatar"], { type: "image/png" }));
            return canvas;
          },
        }),
        [],
      );
      return (
        <div>
          <p>{typeof image === "string" ? image : image.name}</p>
          <button type="button" onClick={onImageReady}>
            Prepare crop
          </button>
        </div>
      );
    }),
  };
});
vi.mock("../actions", () => ({
  loadMemberProfile: vi.fn(),
  saveMemberProfile: vi.fn(),
  loadMemberPreferences: vi.fn(),
  saveMemberPreferences: vi.fn(),
  createMemberPhotoUpload: vi.fn(),
  saveMemberPhoto: vi.fn(),
  loadMemberOriginalPhoto: vi.fn(),
  saveMemberYearJoined: vi.fn(),
}));
const details: MemberProfileDetails = {
  profile: {
    id: "self",
    name: "Jane Doe",
    email: "jane@example.com",
    firstName: "Jane",
    lastName: "Doe",
    phone: null,
    emergencyContact: null,
    emergencyContactName: null,
    emergencyContactRelationship: null,
    emergencyContactPhone: null,
    birthday: null,
    playaName: "Spark",
    bio: "Old bio",
    homeCity: "Oakland",
    otherAllergies: null,
    dietaryRestrictions: [],
    teamInterests: [],
    hasEpipen: false,
    tshirtSize: null,
    referredByUserId: null,
    socialMedia: null,
    showSocialsInDirectory: false,
    directoryNameDisplay: "name",
    role: "member",
    status: "active",
    profilePhotoPath: null,
    referralCode: "invite",
    invitedAt: null,
    yearJoined: 2026,
    is747Alumni: false,
    createdAt: null,
    adminRoles: [],
    shiftCapabilities: [],
  },
  campYear: null,
  yearsAttended: [],
  eventId: null,
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(saveMemberProfile).mockResolvedValue({ ok: true, value: undefined });
});
afterEach(async () => {
  await act(async () => {
    cleanup();
    await nextSchedulerTurn();
  });
  vi.unstubAllGlobals();
});
function form(initialProfile = details) {
  return (
    <ProfileEditForm
      initialProfile={initialProfile}
      year={2031}
      subjectKey="camp:self"
      preferences={{ emailMarketingOptIn: false }}
    />
  );
}
it("adopts shared member controls without W-specific workflows or admin preference fields", () => {
  render(form());
  expect((screen.getByLabelText("Bio") as HTMLTextAreaElement).value).toBe("Old bio");
  expect(screen.getByRole("button", { name: "Upload Photo" })).toBeDefined();
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).toBeDefined();
  expect(screen.queryByRole("heading", { name: "Admin Notifications" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Container Shipping" })).toBeNull();
  expect(screen.queryByRole("heading", { name: "Attendance" })).toBeNull();
});
it("preserves a rejected clear edit and serializable API validation feedback", async () => {
  vi.mocked(saveMemberProfile).mockResolvedValue({ ok: false, reason: "This profile change is not allowed" });
  render(form());
  fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("This profile change is not allowed"));
  expect(saveMemberProfile).toHaveBeenCalledWith({ year: 2031, profile: { bio: null } });
  expect((screen.getByLabelText("Bio") as HTMLTextAreaElement).value).toBe("");
  expect(loadMemberProfile).not.toHaveBeenCalled();
});
it("retries only canonical reads after an acknowledged write, then refreshes the member context", async () => {
  vi.mocked(loadMemberProfile)
    .mockResolvedValueOnce({ ok: false, reason: "Read unavailable" })
    .mockResolvedValueOnce({ ok: true, value: { ...details, profile: { ...details.profile, bio: null } } });
  render(form());
  fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry loading profile" })).toBeDefined());
  fireEvent.click(screen.getByRole("button", { name: "Retry loading profile" }));
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(saveMemberProfile).toHaveBeenCalledOnce();
  expect(loadMemberProfile).toHaveBeenCalledTimes(2);
});

it("preserves year-joined clearing and retries canonical reads without repeating its acknowledged write", async () => {
  vi.mocked(saveMemberYearJoined).mockResolvedValue({ ok: true, value: undefined });
  vi.mocked(loadMemberProfile)
    .mockResolvedValueOnce({ ok: false, reason: "Read unavailable" })
    .mockResolvedValueOnce({ ok: true, value: { ...details, profile: { ...details.profile, yearJoined: null } } });
  render(form());
  fireEvent.change(screen.getByRole("spinbutton", { name: "Year joined" }), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save year joined" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Retry loading year joined" })).toBeDefined());
  expect(saveMemberYearJoined).toHaveBeenCalledWith(null);
  fireEvent.click(screen.getByRole("button", { name: "Retry loading year joined" }));
  await waitFor(() => expect(screen.getByText("Year joined saved.")).toBeDefined());
  expect(saveMemberYearJoined).toHaveBeenCalledOnce();
  expect(loadMemberProfile).toHaveBeenCalledTimes(2);
});

it("loads a fresh retained original, retries reads, and recrops without uploading or replacing the original", async () => {
  vi.mocked(loadMemberOriginalPhoto)
    .mockResolvedValueOnce({ ok: false, reason: "Original unavailable" })
    .mockResolvedValue({ ok: true, value: { url: "https://storage.test/signed-original" } });
  vi.mocked(createMemberPhotoUpload).mockResolvedValue({
    ok: true,
    value: { uploadUrl: "https://storage.test/upload-avatar", key: "self/new-avatar" },
  });
  vi.mocked(saveMemberPhoto).mockResolvedValue({ ok: true, value: { url: "https://storage.test/new-avatar" } });
  const upload = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", upload);
  render(
    form({ ...details, profile: { ...details.profile, profilePhotoPath: "https://storage.test/cropped-avatar" } }),
  );
  fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Unsaved biography" } });
  fireEvent.click(screen.getByRole("button", { name: "Edit photo" }));
  const retry = await screen.findByRole("button", { name: "Retry loading photo" });
  expect(screen.queryByText("https://storage.test/cropped-avatar")).toBeNull();
  expect(createMemberPhotoUpload).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await screen.findByText("https://storage.test/signed-original");
  fireEvent.click(screen.getByRole("button", { name: "Prepare crop" }));
  fireEvent.click(screen.getByRole("button", { name: "Save Photo" }));
  await waitFor(() => expect(saveMemberPhoto).toHaveBeenCalledWith({ key: "self/new-avatar" }));
  expect(createMemberPhotoUpload).toHaveBeenCalledExactlyOnceWith({ contentType: "image/png", kind: "avatar" });
  expect(upload).toHaveBeenCalledExactlyOnceWith(
    "https://storage.test/upload-avatar",
    expect.objectContaining({ method: "PUT" }),
  );
  expect(loadMemberOriginalPhoto).toHaveBeenCalledTimes(2);
  expect((screen.getByLabelText("Bio") as HTMLTextAreaElement).value).toBe("Unsaved biography");
  expect(saveMemberProfile).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Edit photo" }));
  await waitFor(() => expect(loadMemberOriginalPhoto).toHaveBeenCalledTimes(3));
});
