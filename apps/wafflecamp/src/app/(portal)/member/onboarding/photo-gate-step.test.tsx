import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

vi.mock("@/components/member/avatar-editor-modal", () => ({
  AvatarEditorModal: vi.fn(() => null),
}));

vi.mock("@/lib/cookie.client", () => ({
  setClientCookie: vi.fn(),
}));

import { AvatarEditorModal } from "@/components/member/avatar-editor-modal";
import { setClientCookie } from "@/lib/cookie.client";

import { PhotoGateStep } from "./photo-gate-step";

const defaultActions = {
  uploadPhoto: vi.fn().mockResolvedValue({ success: true, data: { url: "https://example.com/photo.jpg" } }),
};

describe("PhotoGateStep", () => {
  it("renders headshot heading and Upload Photo button", () => {
    render(<PhotoGateStep actions={defaultActions} />);
    expect(screen.getByRole("heading", { name: /headshot/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /upload photo/i })).toBeDefined();
  });

  it("renders Upload later button", () => {
    render(<PhotoGateStep actions={defaultActions} />);
    expect(screen.getByRole("button", { name: /upload later/i })).toBeDefined();
  });

  it("sets photo_gate_skipped cookie and calls router.refresh when Upload later is clicked", () => {
    mockRefresh.mockClear();
    render(<PhotoGateStep actions={defaultActions} />);
    fireEvent.click(screen.getByRole("button", { name: /upload later/i }));
    expect(setClientCookie).toHaveBeenCalledWith("photo_gate_skipped", "1", 1);
    expect(mockRefresh).toHaveBeenCalledOnce();
  });

  it("opens editor modal when a file is selected", () => {
    render(<PhotoGateStep actions={defaultActions} />);
    const file = new File(["img"], "photo.jpg", { type: "image/jpeg" });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
    const lastProps = vi.mocked(AvatarEditorModal).mock.lastCall?.[0];
    expect(lastProps).toMatchObject({ open: true, initialImage: file });
  });
});
