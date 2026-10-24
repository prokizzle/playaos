import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { MembersTable } from "./members-table";
import { useMembersQuery } from "./use-members-query";

vi.mock("./use-members-query", () => ({ useMembersQuery: vi.fn() }));
vi.mock("@/hooks/use-data-table-instance", () => ({ useDataTableInstance: () => ({}) }));
vi.mock("@/components/data-table/data-table", () => ({ DataTable: () => <p>Host table</p> }));
vi.mock("@/components/data-table/data-table-pagination", () => ({ DataTablePagination: () => <p>Host pagination</p> }));
vi.mock("./member-actions", () => ({ MemberActions: () => null }));
vi.mock("./member-card", () => ({ MemberCard: () => <p>Host member card</p> }));

const actions = {
  updateProfileRole: vi.fn(),
  updateProfileStatus: vi.fn(),
  updateAdminRoles: vi.fn(),
  updateProfile: vi.fn(),
  deleteProfile: vi.fn(),
  sendInviteToMember: vi.fn(),
};
beforeEach(() => vi.resetAllMocks());

it("adopts shared filters with API-owned current-year wording and keeps host table rendering", () => {
  vi.mocked(useMembersQuery).mockReturnValue({
    data: { members: [], total: 0 },
    isLoading: false,
    isPlaceholderData: false,
    error: null,
    refetch: vi.fn(),
  } as never);
  render(<MembersTable roles={["member"]} statuses={["active"]} currentUserIsSuperAdmin={false} actions={actions} />);
  expect(screen.getByRole("option", { name: "Attending current camp year" })).toBeInTheDocument();
  expect(screen.getByText("Host table")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("combobox", { name: "Role" }), { target: { value: "member" } });
  expect(useMembersQuery).toHaveBeenLastCalledWith(expect.objectContaining({ role: "member", attending: "true" }));
});

it("renders failed-query retry instead of false empty rows and pagination", () => {
  const refetch = vi.fn();
  vi.mocked(useMembersQuery).mockReturnValue({
    data: undefined,
    isLoading: false,
    isPlaceholderData: false,
    error: new Error("Unavailable"),
    refetch,
  } as never);
  render(<MembersTable roles={["member"]} statuses={["active"]} currentUserIsSuperAdmin={false} actions={actions} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Member information is unavailable");
  expect(screen.queryByText("No members yet.")).not.toBeInTheDocument();
  expect(screen.queryByText("Host table")).not.toBeInTheDocument();
  expect(screen.queryByText("Host pagination")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading members" }));
  expect(refetch).toHaveBeenCalledOnce();
});
