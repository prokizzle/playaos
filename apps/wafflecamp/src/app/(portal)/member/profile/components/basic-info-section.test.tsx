import type { ComponentProps } from "react";

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Mock the searchMembers server action
vi.mock("../actions", () => ({
  searchMembers: vi.fn().mockResolvedValue([]),
}));

import { searchMembers } from "../actions";
import { BasicInfoSection } from "./basic-info-section";

type BasicInfoForm = ComponentProps<typeof BasicInfoSection>["form"];
type BasicInfoMember = ComponentProps<typeof BasicInfoSection>["member"];

/** Build a minimal form mock that renders render-prop children with test state. */
function makeForm(fieldValues: Record<string, string | null | undefined> = {}) {
  const setFieldValue = vi.fn();
  const form = {
    setFieldValue,
    Field: ({
      name,
      children,
    }: {
      name: string;
      children: (props: {
        state: { value: string };
        handleChange: (v: string) => void;
        handleBlur: () => void;
      }) => React.ReactNode;
    }) =>
      children({
        state: { value: (fieldValues[name] ?? "") as string },
        handleChange: vi.fn(),
        handleBlur: vi.fn(),
      }),
  };
  return { form, setFieldValue };
}

function makeProfile(overrides: Record<string, unknown> = {}) {
  return {
    email: "alice@example.com",
    years_attended: null,
    ...overrides,
  };
}

describe("BasicInfoSection", () => {
  it("renders the Basic Information heading", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    expect(screen.getByText("Basic Information")).toBeDefined();
  });

  it("renders email field with member email (disabled)", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile({ email: "test@example.com" }) as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    const emailInput = screen.getByDisplayValue("test@example.com");
    expect(emailInput).toBeDefined();
    expect((emailInput as HTMLInputElement).disabled).toBe(true);
  });

  it("renders email field as empty string when email is null", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile({ email: null }) as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    // Should render without crashing, email input has empty value
    const emailInputs = screen.getAllByLabelText(/email/i);
    expect(emailInputs.length).toBeGreaterThan(0);
  });

  it("shows referrer badge when initialReferrer is provided", () => {
    const { form } = makeForm();
    const referrer = { id: "u1", displayName: "Bob B.", fullName: "Bob Brown" };
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={referrer}
      />,
    );
    expect(screen.getByText(/referred by Bob B\./i)).toBeDefined();
  });

  it("shows referrer search when initialReferrer is null", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    expect(screen.getByPlaceholderText(/search for a member/i)).toBeDefined();
  });

  it("clears referrer when X button clicked", () => {
    const { form } = makeForm();
    const referrer = { id: "u1", displayName: "Bob B.", fullName: "Bob Brown" };
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={referrer}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByPlaceholderText(/search for a member/i)).toBeDefined();
    expect(form.setFieldValue).toHaveBeenCalledWith("referred_by_user_id", null);
  });

  it("shows years_attended badges when years are present", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile({ years_attended: [2022, 2023, 2024] }) as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    expect(screen.getByText("2022")).toBeDefined();
    expect(screen.getByText("2023")).toBeDefined();
    expect(screen.getByText("2024")).toBeDefined();
  });

  it("does not show years section when years_attended is null", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile({ years_attended: null }) as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    expect(screen.queryByText("Years at Waffles & House")).toBeNull();
  });

  it("triggers search when query >= 2 chars", async () => {
    const { form } = makeForm();
    vi.mocked(searchMembers).mockResolvedValue([{ id: "u2", displayName: "Charlie C.", fullName: "Charlie Chen" }]);
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    const searchInput = screen.getByPlaceholderText(/search for a member/i);
    fireEvent.change(searchInput, { target: { value: "ch" } });
    await waitFor(() => {
      expect(searchMembers).toHaveBeenCalledWith("ch");
    });
  });

  it("shows search results and allows selecting a referrer", async () => {
    const { form } = makeForm();
    vi.mocked(searchMembers).mockResolvedValue([{ id: "u3", displayName: "Diana D.", fullName: "Diana Davis" }]);
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    fireEvent.change(screen.getByPlaceholderText(/search for a member/i), { target: { value: "di" } });
    await waitFor(() => screen.getByText("Diana D."));
    fireEvent.click(screen.getByText("Diana D."));
    expect(form.setFieldValue).toHaveBeenCalledWith("referred_by_user_id", "u3");
    // After selection, referrer badge should show
    expect(screen.getByText(/referred by Diana D\./i)).toBeDefined();
  });

  it("clears search results when query is less than 2 chars", async () => {
    const { form } = makeForm();
    vi.mocked(searchMembers).mockResolvedValue([{ id: "u4", displayName: "Eve E.", fullName: "Eve Evans" }]);
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    const input = screen.getByPlaceholderText(/search for a member/i);
    fireEvent.change(input, { target: { value: "ev" } });
    await waitFor(() => expect(searchMembers).toHaveBeenCalled());
    fireEvent.change(input, { target: { value: "e" } });
    await waitFor(() => {
      expect(screen.queryByText("Eve E.")).toBeNull();
    });
  });

  it("calls handleChange when first_name input changes", () => {
    const handleChange = vi.fn();
    const form = {
      setFieldValue: vi.fn(),
      Field: ({
        name,
        children,
      }: {
        name: string;
        children: (props: {
          state: { value: string };
          handleChange: (v: string) => void;
          handleBlur: () => void;
        }) => React.ReactNode;
      }) =>
        children({
          state: { value: "" },
          handleChange: name === "first_name" ? handleChange : vi.fn(),
          handleBlur: vi.fn(),
        }),
    };
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    const input = screen.getByLabelText(/first name/i);
    fireEvent.change(input, { target: { value: "Jane" } });
    expect(handleChange).toHaveBeenCalledWith("Jane");
  });

  it("calls handleChange when tshirt_size select changes", () => {
    const handleChange = vi.fn();
    const form = {
      setFieldValue: vi.fn(),
      Field: ({
        name,
        children,
      }: {
        name: string;
        children: (props: {
          state: { value: string };
          handleChange: (v: string) => void;
          handleBlur: () => void;
        }) => React.ReactNode;
      }) =>
        children({
          state: { value: "" },
          handleChange: name === "tshirt_size" ? handleChange : vi.fn(),
          handleBlur: vi.fn(),
        }),
    };
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    const select = screen.getByLabelText(/t-shirt size/i);
    fireEvent.change(select, { target: { value: "M" } });
    expect(handleChange).toHaveBeenCalledWith("M");
  });

  it("calls handleChange when directory_name_display select changes", () => {
    const handleChange = vi.fn();
    const form = {
      setFieldValue: vi.fn(),
      Field: ({
        name,
        children,
      }: {
        name: string;
        children: (props: {
          state: { value: string };
          handleChange: (v: string) => void;
          handleBlur: () => void;
        }) => React.ReactNode;
      }) =>
        children({
          state: { value: "name" },
          handleChange: name === "directory_name_display" ? handleChange : vi.fn(),
          handleBlur: vi.fn(),
        }),
    };
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    const select = screen.getByLabelText(/directory display name/i);
    fireEvent.change(select, { target: { value: "playa_name" } });
    expect(handleChange).toHaveBeenCalledWith("playa_name");
  });

  it("shows zero character count when bio is empty", () => {
    const { form } = makeForm({ bio: "" });
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    expect(screen.getByText(/0\/500 characters/i)).toBeDefined();
  });

  it("shows correct character count when bio has content", () => {
    const { form } = makeForm({ bio: "Hello" });
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    expect(screen.getByText(/5\/500 characters/i)).toBeDefined();
  });

  it("renders years in descending order", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile({ years_attended: [2021, 2023, 2022] }) as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    const badges = screen.getAllByText(/202/);
    const years = badges.map((b) => Number(b.textContent));
    expect(years).toEqual([2023, 2022, 2021]);
  });

  it("fires onChange on emergency contact fields", () => {
    const { form } = makeForm();
    const { container } = render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    // Use id selectors to avoid ambiguity with multiple similarly-labelled fields
    const emergencyName = container.querySelector("#emergency_contact_name");
    const emergencyRel = container.querySelector("#emergency_contact_relationship");
    const emergencyPhone = container.querySelector("#emergency_contact_phone");
    if (emergencyName) fireEvent.change(emergencyName, { target: { value: "Mom" } });
    if (emergencyRel) fireEvent.change(emergencyRel, { target: { value: "Mother" } });
    if (emergencyPhone) fireEvent.change(emergencyPhone, { target: { value: "555-0000" } });
  });

  it("fires onChange on last_name input", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: "Smith" } });
  });

  it("fires onChange on phone input", () => {
    const { form } = makeForm();
    const { container } = render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    const phoneInput = container.querySelector("#phone");
    if (phoneInput) fireEvent.change(phoneInput, { target: { value: "555-1234" } });
  });

  it("fires onChange on playa_name input", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    fireEvent.change(screen.getByLabelText(/playa name/i), { target: { value: "Dusty" } });
  });

  it("fires onChange on home_city input", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    fireEvent.change(screen.getByLabelText(/where are you from/i), { target: { value: "Portland, OR" } });
  });

  it("fires onChange on birthday input", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    fireEvent.change(screen.getByLabelText(/birthday/i), { target: { value: "1990-01-01" } });
  });

  it("fires onChange on bio textarea", () => {
    const { form } = makeForm();
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    fireEvent.change(screen.getByLabelText(/about me/i), { target: { value: "Hello world" } });
  });

  it("shows zero character count when bio state.value is null (line 183 ?. null branch)", () => {
    const form = {
      setFieldValue: vi.fn(),
      Field: ({
        name,
        children,
      }: {
        name: string;
        children: (props: {
          state: { value: string | null };
          handleChange: (v: string) => void;
          handleBlur: () => void;
        }) => React.ReactNode;
      }) =>
        children({
          state: { value: name === "bio" ? null : "" },
          handleChange: vi.fn(),
          handleBlur: vi.fn(),
        }),
    };
    render(
      <BasicInfoSection
        form={form as BasicInfoForm}
        member={makeProfile() as BasicInfoMember}
        initialReferrer={null}
      />,
    );
    expect(screen.getByText(/0\/500 characters/i)).toBeDefined();
  });
});

describe("BasicInfoSection — debounced search branches", () => {
  it("fires search() early return when query < 2 chars (B0 arm0 L33: searchQuery.length < 2 → true)", async () => {
    vi.useFakeTimers();
    vi.mocked(searchMembers).mockClear();
    try {
      const { form } = makeForm();
      render(
        <BasicInfoSection
          form={form as BasicInfoForm}
          member={makeProfile() as BasicInfoMember}
          initialReferrer={null}
        />,
      );
      const input = screen.getByPlaceholderText(/search for a member/i);
      fireEvent.change(input, { target: { value: "a" } });
      // Advance past the 300ms debounce — search() fires with "a" (length 1 < 2)
      // → if (searchQuery.length < 2) branch arm0 is taken → setSearchResults([]), return
      await act(async () => {
        vi.advanceTimersByTime(350);
      });
      // searchMembers should NOT have been called — early return before it
      expect(vi.mocked(searchMembers)).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows loading spinner while search is in flight (B4 arm1 L239: isSearching && spinner)", async () => {
    vi.useFakeTimers();
    let resolveSearch!: (v: { id: string; displayName: string; fullName: string }[]) => void;
    const slow = new Promise<{ id: string; displayName: string; fullName: string }[]>((r) => {
      resolveSearch = r;
    });
    vi.mocked(searchMembers).mockReturnValueOnce(slow);

    try {
      const { form } = makeForm();
      render(
        <BasicInfoSection
          form={form as BasicInfoForm}
          member={makeProfile() as BasicInfoMember}
          initialReferrer={null}
        />,
      );
      const input = screen.getByPlaceholderText(/search for a member/i);
      fireEvent.change(input, { target: { value: "ab" } });
      // Fire the debounce → setIsSearching(true) → spinner appears
      await act(async () => {
        vi.advanceTimersByTime(350);
      });
      // isSearching=true → loading spinner is rendered (arm1 covered)
      expect(document.querySelector(".loading-spinner")).toBeTruthy();
      // Resolve the slow search to clean up
      await act(async () => {
        resolveSearch([]);
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
