import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AdminMemberRoster } from "./admin-member-roster";

describe("AdminMemberRoster", () => {
  it("forwards controlled filters/search and retains host row/table/pagination presentation", () => {
    const search = vi.fn();
    const filter = vi.fn();
    const clear = vi.fn();
    render(
      <AdminMemberRoster
        rows={[{ id: "m1", name: "Camper" }]}
        search={{ value: "", onChange: search }}
        filters={[
          {
            id: "role",
            label: "Role",
            value: "all",
            options: [
              { value: "all", label: "All roles" },
              { value: "member", label: "Members" },
            ],
            onChange: filter,
          },
        ]}
        filtered
        onClear={clear}
        desktopTable={<p>Host table</p>}
        pagination={<p>Host pagination</p>}
        renderMobileRow={(row) => <p>{row.name}</p>}
      />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Search" }), { target: { value: "Camp" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Role" }), { target: { value: "member" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(search).toHaveBeenCalledWith("Camp");
    expect(filter).toHaveBeenCalledWith("member");
    expect(clear).toHaveBeenCalledOnce();
    expect(screen.getByText("Camper")).toBeInTheDocument();
    expect(screen.getByText("Host table")).toBeInTheDocument();
    expect(screen.getByText("Host pagination")).toBeInTheDocument();
  });

  it("shows unavailable/retry without claiming empty results or exposing stale rows", () => {
    const retry = vi.fn();
    render(
      <AdminMemberRoster
        rows={[{ id: "stale" }]}
        search={{ value: "", onChange: vi.fn() }}
        filters={[]}
        error="Member read failed"
        onRetry={retry}
        desktopTable={<p>Stale table</p>}
        pagination={<p>Zero count</p>}
        renderMobileRow={() => <p>Stale person</p>}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Member read failed");
    expect(screen.queryByText("Stale table")).not.toBeInTheDocument();
    expect(screen.queryByText("Stale person")).not.toBeInTheDocument();
    expect(screen.queryByText("Zero count")).not.toBeInTheDocument();
    expect(screen.queryByText("No members yet.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry loading members" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("supports independent loading slots and explains filtered empty results", () => {
    const props = {
      rows: [],
      search: { value: "", onChange: vi.fn() },
      filters: [],
      desktopTable: <p>Empty host table</p>,
      renderMobileRow: () => null,
    };
    const { rerender } = render(
      <AdminMemberRoster
        {...props}
        loading
        loadingMobile={<p>Mobile loading</p>}
        loadingDesktop={<p>Desktop loading</p>}
      />,
    );
    expect(screen.getByText("Mobile loading")).toBeInTheDocument();
    expect(screen.getByText("Desktop loading")).toBeInTheDocument();
    expect(screen.queryByText("Empty host table")).not.toBeInTheDocument();
    rerender(<AdminMemberRoster {...props} filtered />);
    expect(screen.getByText("No members match your filters.")).toBeInTheDocument();
  });
});
