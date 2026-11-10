import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Profile } from "@/app/(portal)/member/profile/profile.types";

import { AdminProfileEditor } from "./admin-profile-editor";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

vi.mock("@/app/(portal)/member/profile/profile-form", () => ({
  ProfileForm: () => <div data-testid="profile-form" />,
}));

const baseMember: Profile = {
  id: "user-1",
  role: "member",
  status: "active",
  admin_roles: [],
  name: "Test User",
  email: "test@example.com",
  first_name: "Test",
  last_name: "User",
  phone: null,
  emergency_contact_name: null,
  emergency_contact_phone: null,
  dietary_restrictions: null,
  tshirt_size: null,
  onboarding_password_done: false,
  referred_by_user_id: null,
  is_developer: false,
  created_at: "2024-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
  birthday: null,
  home_city: null,
  profile_photo_path: null,
  is_747_alumni: null,
  year_joined: null,
  is_attending_this_year: false,
};

const defaultActions = {
  updateProfileRole: vi.fn().mockResolvedValue({ success: true }),
  updateProfileStatus: vi.fn().mockResolvedValue({ success: true }),
  updateAdminRoles: vi.fn().mockResolvedValue({ success: true }),
  updateProfileFull: vi.fn().mockResolvedValue({ success: undefined }),
  updateAttendanceResponse: vi.fn().mockResolvedValue({ success: true }),
  adminUploadMemberPhoto: vi.fn().mockResolvedValue({ success: true, data: { url: "https://example.com/p.jpg" } }),
};

const renderEditor = (overrides: Partial<Parameters<typeof AdminProfileEditor>[0]> = {}) =>
  render(
    <AdminProfileEditor
      member={baseMember}
      currentAttendanceResponse={null}
      currentYear={2026}
      referrer={null}
      eventDates={null}
      currentUserIsSuperAdmin={false}
      actions={defaultActions}
      {...overrides}
    />,
  );

describe("AdminProfileEditor — attendance section", () => {
  beforeEach(() => {
    mockRefresh.mockClear();
    vi.clearAllMocks();
    Object.assign(defaultActions, {
      updateProfileRole: vi.fn().mockResolvedValue({ success: true }),
      updateProfileStatus: vi.fn().mockResolvedValue({ success: true }),
      updateAdminRoles: vi.fn().mockResolvedValue({ success: true }),
      updateProfileFull: vi.fn().mockResolvedValue({ success: undefined }),
      updateAttendanceResponse: vi.fn().mockResolvedValue({ success: true }),
      adminUploadMemberPhoto: vi.fn().mockResolvedValue({ success: true, data: { url: "https://example.com/p.jpg" } }),
    });
  });

  it("renders the attendance section heading with the current year", () => {
    renderEditor();
    expect(screen.getByText("Attendance (2026)")).toBeInTheDocument();
  });

  it("shows 'Not set' option and all attendance response options", () => {
    renderEditor();
    const select = screen.getByRole("combobox", { name: /attendance response/i });
    expect(select).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Not set" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Attending" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /not attending/i })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Undecided" })).toBeInTheDocument();
  });

  it("initialises the select with the current attendance response", () => {
    renderEditor({ currentAttendanceResponse: "attending" });
    const select = screen.getByRole("combobox", { name: /attendance response/i }) as HTMLSelectElement;
    expect(select.value).toBe("attending");
  });

  it("calls updateAttendanceResponse and refreshes on a successful change", async () => {
    const updateAttendanceResponse = vi.fn().mockResolvedValue({ success: true });
    renderEditor({ actions: { ...defaultActions, updateAttendanceResponse } });

    fireEvent.change(screen.getByRole("combobox", { name: /attendance response/i }), {
      target: { value: "attending" },
    });

    await waitFor(() => expect(updateAttendanceResponse).toHaveBeenCalledWith("user-1", "attending"));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Updated successfully!"));
  });

  it("maps empty string selection to null (clearing attendance)", async () => {
    const updateAttendanceResponse = vi.fn().mockResolvedValue({ success: true });
    renderEditor({
      currentAttendanceResponse: "attending",
      actions: { ...defaultActions, updateAttendanceResponse },
    });

    fireEvent.change(screen.getByRole("combobox", { name: /attendance response/i }), {
      target: { value: "" },
    });

    await waitFor(() => expect(updateAttendanceResponse).toHaveBeenCalledWith("user-1", null));
  });

  it("reverts the select and shows an error alert when the action returns an error", async () => {
    const updateAttendanceResponse = vi.fn().mockResolvedValue({ success: false, error: "DB write failed" });
    renderEditor({
      currentAttendanceResponse: "attending",
      actions: { ...defaultActions, updateAttendanceResponse },
    });

    const select = screen.getByRole("combobox", { name: /attendance response/i }) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "not_attending" } });

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("DB write failed"));
    expect(select.value).toBe("attending");
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("reverts and shows fallback error when the action throws", async () => {
    const updateAttendanceResponse = vi.fn().mockRejectedValue(new Error("network down"));
    renderEditor({
      currentAttendanceResponse: "undecided",
      actions: { ...defaultActions, updateAttendanceResponse },
    });

    const select = screen.getByRole("combobox", { name: /attendance response/i }) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "attending" } });

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Failed to update attendance."));
    expect(select.value).toBe("undecided");
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
