import type { MemberPreferences as Preferences } from "@playaos/api-client";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { MemberPreferences } from "./member-preferences";

const base: Preferences = { emailMarketingOptIn: false };
const admin: Preferences = {
  ...base,
  adminNotifications: {
    applications: true,
    payments: true,
    shifts: true,
    logistics: true,
    shiftCoverageAlerts: false,
  },
};
it("labels marketing consent accessibly and keeps admin controls response-gated", () => {
  render(<MemberPreferences preferences={base} onSave={vi.fn()} loadPreferences={vi.fn()} />);
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeChecked();
  expect(screen.queryByRole("checkbox", { name: "Applications" })).toBeNull();
  expect(screen.getByText("Required")).toBeTruthy();
});
it("resets pending and preserves current consent when saving throws", async () => {
  const save = vi.fn().mockRejectedValue(new Error("offline"));
  const load = vi.fn();
  render(<MemberPreferences preferences={base} onSave={save} loadPreferences={load} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("offline");
  const toggle = screen.getByRole("checkbox", { name: "Community Updates" });
  expect(toggle).not.toBeChecked();
  expect(toggle).not.toBeDisabled();
  expect(load).not.toHaveBeenCalled();
});
it("uses canonical consent after save instead of assuming the requested value", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const load = vi.fn().mockResolvedValue(base);
  render(<MemberPreferences preferences={base} onSave={save} loadPreferences={load} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  await screen.findByRole("status");
  expect(save).toHaveBeenCalledWith({ emailMarketingOptIn: true });
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeChecked();
});
it("retries only the read when a successful write cannot be reloaded", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ emailMarketingOptIn: true });
  render(<MemberPreferences preferences={base} onSave={save} loadPreferences={load} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  const retry = await screen.findByRole("button", { name: "Retry loading preferences" });
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).toBeDisabled();
  fireEvent.click(retry);
  await screen.findByRole("status");
  expect(save).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).toBeChecked();
});
it("sends only the changed admin flag and hides controls after capability is revoked", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  render(<MemberPreferences preferences={admin} onSave={save} loadPreferences={vi.fn().mockResolvedValue(base)} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Shift coverage alerts" }));
  await screen.findByRole("status");
  expect(save).toHaveBeenCalledWith({ adminNotifications: { shiftCoverageAlerts: true } });
  expect(screen.queryByRole("checkbox", { name: "Applications" })).toBeNull();
});
it("ignores an old reload after a new host snapshot replaces preferences", async () => {
  let finish: ((prefs: Preferences) => void) | undefined;
  const load = vi.fn(
    () =>
      new Promise<Preferences>((resolve) => {
        finish = resolve;
      }),
  );
  const save = vi.fn().mockResolvedValue(undefined);
  const { rerender } = render(<MemberPreferences preferences={base} onSave={save} loadPreferences={load} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  rerender(<MemberPreferences preferences={{ emailMarketingOptIn: true }} onSave={save} loadPreferences={load} />);
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeDisabled();
  finish?.(base);
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeDisabled());
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).toBeChecked();
});

it("unlocks a new host snapshot even when the superseded read never settles", async () => {
  const load = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<Preferences>(() => {
          /* Deliberately never resolves: the next snapshot must release the read lock. */
        }),
    )
    .mockResolvedValueOnce(base);
  const save = vi.fn().mockResolvedValue(undefined);
  const { rerender } = render(<MemberPreferences preferences={base} onSave={save} loadPreferences={load} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
  rerender(<MemberPreferences preferences={{ emailMarketingOptIn: true }} onSave={save} loadPreferences={load} />);
  const toggle = screen.getByRole("checkbox", { name: "Community Updates" });
  expect(toggle).not.toBeDisabled();
  fireEvent.click(toggle);
  await screen.findByRole("status");
  expect(save).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenLastCalledWith({ emailMarketingOptIn: false });
});
it("keeps a real write locked across host snapshots until the write settles", async () => {
  let finish: (() => void) | undefined;
  const save = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const load = vi.fn();
  const { rerender } = render(
    <MemberPreferences preferences={base} subjectKey="actor-a" onSave={save} loadPreferences={load} />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  rerender(
    <MemberPreferences
      preferences={{ emailMarketingOptIn: true }}
      subjectKey="actor-b"
      onSave={save}
      loadPreferences={load}
    />,
  );
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  expect(save).toHaveBeenCalledTimes(1);
  finish?.();
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeDisabled());
  expect(load).not.toHaveBeenCalled();
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).toBeChecked();
});

it("reconciles a successful write after a same-actor host snapshot arrives during the write", async () => {
  let finish: (() => void) | undefined;
  const save = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const load = vi.fn().mockResolvedValue({ emailMarketingOptIn: true });
  const { rerender } = render(
    <MemberPreferences preferences={base} subjectKey="actor" onSave={save} loadPreferences={load} />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  rerender(
    <MemberPreferences
      preferences={{ emailMarketingOptIn: false }}
      subjectKey="actor"
      onSave={save}
      loadPreferences={load}
    />,
  );
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).toBeDisabled();
  finish?.();
  await screen.findByRole("status");
  expect(load).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).toBeChecked();
});

it("shows a same-actor write rejection after a host snapshot replaced preferences", async () => {
  let reject: ((error: Error) => void) | undefined;
  const save = vi.fn(
    () =>
      new Promise<void>((_resolve, fail) => {
        reject = fail;
      }),
  );
  const load = vi.fn();
  const { rerender } = render(
    <MemberPreferences preferences={base} subjectKey="actor" onSave={save} loadPreferences={load} />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  rerender(<MemberPreferences preferences={{ ...base }} subjectKey="actor" onSave={save} loadPreferences={load} />);
  reject?.(new Error("Consent could not be saved"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Consent could not be saved");
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeDisabled();
  expect(load).not.toHaveBeenCalled();
});
it("does not show a previous actor's write rejection after switching subjects", async () => {
  let reject: ((error: Error) => void) | undefined;
  const save = vi.fn(
    () =>
      new Promise<void>((_resolve, fail) => {
        reject = fail;
      }),
  );
  const load = vi.fn();
  const { rerender } = render(
    <MemberPreferences preferences={base} subjectKey="actor-a" onSave={save} loadPreferences={load} />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  rerender(<MemberPreferences preferences={{ ...base }} subjectKey="actor-b" onSave={save} loadPreferences={load} />);
  reject?.(new Error("Previous actor failed"));
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeDisabled());
  expect(screen.queryByRole("alert")).toBeNull();
});

it("preserves a write failure across later snapshots until a retry or subject change", async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error("Consent could not be saved")).mockResolvedValue(undefined);
  const load = vi.fn().mockResolvedValue({ emailMarketingOptIn: true });
  const { rerender } = render(
    <MemberPreferences preferences={base} subjectKey="actor-a" onSave={save} loadPreferences={load} />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  await screen.findByRole("alert");
  rerender(<MemberPreferences preferences={{ ...base }} subjectKey="actor-a" onSave={save} loadPreferences={load} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Consent could not be saved");
  expect(load).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  expect(screen.queryByRole("alert")).toBeNull();
  await screen.findByRole("status");
  expect(save).toHaveBeenCalledTimes(2);
  save.mockRejectedValue(new Error("Another failure"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  await screen.findByRole("alert");
  rerender(<MemberPreferences preferences={{ ...base }} subjectKey="actor-b" onSave={save} loadPreferences={load} />);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("clears a reload failure when a canonical host snapshot arrives without repeating the write", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const load = vi.fn().mockRejectedValue(new Error("offline"));
  const { rerender } = render(
    <MemberPreferences preferences={base} subjectKey="actor" onSave={save} loadPreferences={load} />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Community Updates" }));
  await screen.findByRole("alert");
  rerender(
    <MemberPreferences
      preferences={{ emailMarketingOptIn: true }}
      subjectKey="actor"
      onSave={save}
      loadPreferences={load}
    />,
  );
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "Retry loading preferences" })).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Community Updates" })).not.toBeDisabled();
  expect(save).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(1);
});
