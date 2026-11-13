import type { MemberProfileDetails } from "@playaos/api-client";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadMemberProfile, saveMemberProfile } from "./profile-editor-actions";
import { SelfProfileForm } from "./self-profile-form";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("next/image", () => ({ default: ({ alt, src }: { alt: string; src: string }) => <img alt={alt} src={src} /> }));
vi.mock("./actions", () => ({ searchMembers: vi.fn().mockResolvedValue([]) }));
vi.mock("./profile-editor-actions", () => ({ loadMemberProfile: vi.fn(), saveMemberProfile: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

function profile(): MemberProfileDetails {
  return {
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
      bio: "Original bio",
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
    yearsAttended: [2026],
    eventId: null,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(saveMemberProfile).mockResolvedValue({ success: true, data: undefined });
});

describe("Wafflecamp shared self-profile adoption", () => {
  it("shows a serialized server validation failure without losing edits or reloading", async () => {
    vi.mocked(saveMemberProfile).mockResolvedValue({
      success: false,
      error: "This referrer is no longer eligible",
      code: "VALIDATION",
    });
    render(
      <SelfProfileForm
        initialProfile={profile()}
        year={2031}
        scope={undefined}
        initialReferrer={null}
        gravatarUrl={null}
        eventDates={null}
      />,
    );
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Keep my draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This referrer is no longer eligible");
    expect(screen.getByLabelText("Bio")).toHaveValue("Keep my draft");
    expect(loadMemberProfile).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
  it("saves explicit edits through actor-bound actions and refreshes only after a canonical reread", async () => {
    const initialProfile = profile();
    vi.mocked(loadMemberProfile).mockResolvedValue({
      success: true,
      data: {
        ...initialProfile,
        profile: { ...initialProfile.profile, bio: null },
      },
    });
    render(
      <SelfProfileForm
        initialProfile={initialProfile}
        year={2031}
        scope={undefined}
        initialReferrer={null}
        gravatarUrl={null}
        eventDates={null}
      />,
    );
    expect(screen.getByRole("heading", { name: "Container Shipping" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(saveMemberProfile).toHaveBeenCalledOnce());
    expect(saveMemberProfile).toHaveBeenCalledWith(undefined, 2031, { year: 2031, profile: { bio: null } });
    await screen.findByText("Profile saved successfully!");
    expect(loadMemberProfile).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Bio")).toHaveValue("");
  });

  it("previews the unsaved draft with Wafflecamp's directory card without writing it", () => {
    render(
      <SelfProfileForm
        initialProfile={profile()}
        year={2031}
        scope={undefined}
        initialReferrer={null}
        gravatarUrl={null}
        eventDates={null}
      />,
    );
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Unsaved camper bio" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview directory profile" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Jane D.")).toBeInTheDocument();
    expect(within(dialog).getByText("Unsaved camper bio")).toBeInTheDocument();
    expect(saveMemberProfile).not.toHaveBeenCalled();
  });

  it("passes the editor's active camp year into the attendance preview", () => {
    const clockYear = vi.spyOn(Date.prototype, "getFullYear").mockReturnValue(2026);
    try {
      render(
        <SelfProfileForm
          initialProfile={profile()}
          year={2027}
          scope={undefined}
          initialReferrer={null}
          gravatarUrl={null}
          eventDates={null}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Yes, I'm attending!" }));
      fireEvent.click(screen.getByRole("button", { name: "Preview directory profile" }));
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getByText("Attending 2027")).toBeInTheDocument();
      expect(within(dialog).queryByText("Attending 2026")).not.toBeInTheDocument();
      expect(saveMemberProfile).not.toHaveBeenCalled();
    } finally {
      clockYear.mockRestore();
    }
  });

  it("retries only the canonical read after a saved profile cannot be refreshed", async () => {
    const initialProfile = profile();
    vi.mocked(loadMemberProfile)
      .mockResolvedValueOnce({ success: false, error: "offline", code: "UNKNOWN" })
      .mockResolvedValueOnce({ success: true, data: initialProfile });
    render(
      <SelfProfileForm
        initialProfile={initialProfile}
        year={2031}
        scope={undefined}
        initialReferrer={null}
        gravatarUrl={null}
        eventDates={null}
      />,
    );
    fireEvent.change(screen.getByLabelText("Bio"), { target: { value: "Updated" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await screen.findByRole("alert");
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Retry loading profile" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(saveMemberProfile).toHaveBeenCalledOnce();
    expect(loadMemberProfile).toHaveBeenCalledTimes(2);
  });
});
