import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockRefresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));

// ProfileForm pulls in the full member-profile form tree — mock it so this
// test stays isolated to AdminProfileEditor's own action-calling logic.
vi.mock("@/app/member/profile/profile-form", () => ({ ProfileForm: () => null }));

import { AdminProfileEditor, type AdminProfileEditorActions } from "./admin-profile-editor";

const member = { id: "member-1", role: "member", status: "active", adminRoles: [] };

function makeActions(overrides: Partial<AdminProfileEditorActions> = {}) {
  return {
    updateProfileRole: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    updateProfileStatus: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    updateAdminRoles: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    updateProfileFull: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    ...overrides,
  };
}

describe("AdminProfileEditor", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("calls actions.updateProfileRole with the new role and refreshes on success", async () => {
    const actions = makeActions();
    render(<AdminProfileEditor member={member} referrer={null} actions={actions} />);

    fireEvent.change(screen.getByLabelText(/^role$/i), { target: { value: "admin" } });

    await waitFor(() => {
      expect(actions.updateProfileRole).toHaveBeenCalledWith("member-1", "admin");
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it("surfaces the error and does not refresh when updateProfileStatus fails", async () => {
    const actions = makeActions({
      updateProfileStatus: vi
        .fn()
        .mockResolvedValue({ success: false, error: "Cannot deactivate self", code: "CONFLICT" }),
    });
    render(<AdminProfileEditor member={member} referrer={null} actions={actions} />);

    fireEvent.change(screen.getByLabelText(/^status$/i), { target: { value: "inactive" } });

    expect(await screen.findByText("Cannot deactivate self")).toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
