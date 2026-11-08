// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { updateProfile } from "./actions";
import { ProfileForm } from "./profile-form";
import { makeProfile } from "./profile-test-factory";

// Mock next/image to render a plain img
vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { fill: _fill, ...rest } = props;
    // biome-ignore lint: test mock
    return <img {...(rest as any)} />;
  },
}));

// Mock the server actions
// Root Vitest resolves `@/` to root `src/` first, which has its own copy of this card; load the
// portal copy the form actually ships with.
vi.mock(
  "@/components/member/directory-profile-card",
  () => import("../../../components/member/directory-profile-card"),
);

vi.mock("./actions", () => ({
  updateProfile: vi.fn(async () => ({ success: true })),
  searchMembers: vi.fn(async () => []),
}));

beforeEach(() => {
  vi.mocked(updateProfile).mockReset();
  vi.mocked(updateProfile).mockResolvedValue({ success: true, data: undefined });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("ProfileForm", () => {
  it("renders basic form fields", () => {
    render(<ProfileForm member={makeProfile()} initialReferrer={null} />);

    expect(screen.getByLabelText("First Name *")).toBeTruthy();
    expect(screen.getByLabelText("Last Name *")).toBeTruthy();
    expect(screen.getByLabelText("Phone", { selector: "#phone" })).toBeTruthy();
    expect(screen.getByText("Save Profile")).toBeTruthy();
  });

  it("shows the preview button that opens a modal", () => {
    render(<ProfileForm member={makeProfile()} initialReferrer={null} />);

    expect(screen.getByText("Preview Directory Profile")).toBeTruthy();
    // Modal dialog is rendered in the DOM
    expect(screen.getByText("Directory Preview")).toBeTruthy();
  });

  it("preview modal contains directory card with profile data", () => {
    render(
      <ProfileForm
        member={makeProfile({ bio: "Hello world" })}
        initialReferrer={null}
        gravatarUrl="https://gravatar.com/test"
      />,
    );

    // Dialog content is in the DOM (JSDOM doesn't support open/close)
    expect(screen.getByText("This is how your profile appears to other campmates in the directory.")).toBeTruthy();
    // Bio appears in both the textarea (controlled input) and the preview card
    expect(screen.getAllByText("Hello world").length).toBeGreaterThanOrEqual(1);
  });

  it("preview shows composed name from first_name and last_name", () => {
    render(<ProfileForm member={makeProfile({ firstName: "Alice", lastName: "Smith" })} initialReferrer={null} />);

    expect(screen.getByText("Alice S.")).toBeTruthy();
  });

  it("preview updates live as user types", async () => {
    render(<ProfileForm member={makeProfile()} initialReferrer={null} />);

    // Type in bio field
    const bioField = screen.getByLabelText("About Me");
    fireEvent.change(bioField, { target: { value: "New bio text" } });

    // Preview should show the updated bio (also appears in the controlled textarea)
    await waitFor(() => {
      expect(screen.getAllByText("New bio text").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("calls onSave with form data on submit", async () => {
    const onSave = vi.fn(async () => ({ success: true }));

    render(<ProfileForm member={makeProfile()} initialReferrer={null} onSave={onSave} />);

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });

  it("displays success message after save", async () => {
    const onSave = vi.fn(async () => ({ success: true }));

    render(<ProfileForm member={makeProfile()} initialReferrer={null} onSave={onSave} />);

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(screen.getByText("Profile updated!")).toBeTruthy();
    });
  });

  it("displays error message when save fails", async () => {
    const onSave = vi.fn(async () => ({ error: "Something went wrong" }));

    render(<ProfileForm member={makeProfile()} initialReferrer={null} onSave={onSave} />);

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(screen.getByText("Something went wrong")).toBeTruthy();
    });
  });

  it("shows referrer badge when initialReferrer is provided", () => {
    render(
      <ProfileForm
        member={makeProfile({ referredByUserId: "ref-1" })}
        initialReferrer={{ id: "ref-1", displayName: "Bob S.", fullName: "Bob Smith" }}
      />,
    );

    expect(screen.getByText("Referred by Bob S.")).toBeTruthy();
  });

  it("shows the read-only admin team label in the directory preview for admins", () => {
    render(
      <ProfileForm member={makeProfile({ role: "admin" })} initialReferrer={null} adminTeamLabel="Kitchen Lead" />,
    );
    expect(screen.getByText("Kitchen Lead")).toBeTruthy();
  });

  it("allows an admin to submit successfully (no self-edit title field)", async () => {
    const onSave = vi.fn(async () => ({ success: true }));
    render(<ProfileForm member={makeProfile({ role: "admin" })} initialReferrer={null} onSave={onSave} />);

    fireEvent.click(screen.getByText("Save Profile"));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });

  it("saves through updateProfile with the rendered scope token when onSave is not provided", async () => {
    // Arrange
    render(<ProfileForm member={makeProfile()} initialReferrer={null} scopeToken="event-a" eventName="Burn 2026" />);

    // Act
    fireEvent.click(screen.getByText("Save Profile"));

    // Assert
    await waitFor(() => {
      expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ first_name: "Jane" }), "event-a");
    });
  });

  it("fails without calling updateProfile when there is neither a scope token nor onSave", async () => {
    // Arrange
    render(<ProfileForm member={makeProfile()} initialReferrer={null} />);

    // Act
    fireEvent.click(screen.getByText("Save Profile"));

    // Assert
    await waitFor(() => {
      expect(screen.getByText("This page is out of date. Reload and try again.")).toBeTruthy();
    });
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it("round-trips stored Burner Air and Private Plane values instead of blanking them", async () => {
    // Arrange
    const onSave = vi.fn(async () => ({ success: true as const, data: undefined }));
    render(
      <ProfileForm
        member={makeProfile({
          transport_mode: "burner_air",
          burner_air_arrival_date: "2026-08-29",
          burner_air_arrival_time: "10:00",
          private_plane_departure_date: "2026-09-05",
        })}
        initialReferrer={null}
        onSave={onSave}
      />,
    );

    // Act
    fireEvent.click(screen.getByText("Save Profile"));

    // Assert
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          burner_air_arrival_date: "2026-08-29",
          burner_air_arrival_time: "10:00",
          private_plane_departure_date: "2026-09-05",
        }),
      );
    });
  });

  describe("attendance response buttons", () => {
    it("renders all three attendance buttons", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} eventName="Burn 2026" />);
      expect(screen.getByText("Yes, I'm attending!")).toBeTruthy();
      expect(screen.getByText("Not this event")).toBeTruthy();
      expect(screen.getByText("Will you be joining Burn 2026?")).toBeTruthy();
      expect(screen.getByText("I'm not sure yet")).toBeTruthy();
    });

    it("allows clicking attending button", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} eventName="Burn 2026" />);
      const attendingBtn = screen.getByText("Yes, I'm attending!").closest("button")!;
      fireEvent.click(attendingBtn);
      await waitFor(() => {
        expect(attendingBtn.className).toContain("btn-success");
      });
    });

    it("allows clicking not_attending button", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} eventName="Burn 2026" />);
      const notAttendingBtn = screen.getByText("Not this event").closest("button")!;
      fireEvent.click(notAttendingBtn);
      await waitFor(() => {
        expect(notAttendingBtn.className).toContain("btn-error");
      });
    });

    it("allows clicking undecided button", async () => {
      render(
        <ProfileForm
          member={makeProfile({ attendance_response: "attending" })}
          initialReferrer={null}
          eventName="Burn 2026"
        />,
      );
      const undecidedBtn = screen.getByText("I'm not sure yet").closest("button")!;
      fireEvent.click(undecidedBtn);
      await waitFor(() => {
        expect(undecidedBtn.className).toContain("btn-neutral");
      });
    });

    it("sends the attendance answer on an event scope", async () => {
      // Arrange
      render(
        <ProfileForm
          member={makeProfile({ attendance_response: "attending" })}
          initialReferrer={null}
          scopeToken="event-a"
          eventName="Burn 2026"
        />,
      );

      // Act
      fireEvent.click(screen.getByText("Save Profile"));

      // Assert
      await waitFor(() => {
        expect(updateProfile).toHaveBeenCalledWith(
          expect.objectContaining({ attendance_response: "attending" }),
          "event-a",
        );
      });
    });

    it("labels the preview's attending badge with the event, not the clock year", () => {
      // Arrange
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));

      // Act
      render(
        <ProfileForm
          member={makeProfile({ attendance_response: "attending" })}
          initialReferrer={null}
          scopeToken="event-a"
          year={2026}
          eventName="Burn 2026"
        />,
      );

      // Assert
      expect(screen.getByText("Attending Burn 2026")).toBeTruthy();
      expect(screen.queryByText(/Attending 2031/)).toBeNull();
    });

    it("hides attendance and strips it from the save on an annual scope, with no clock-year heading", async () => {
      // Arrange
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
      render(
        <ProfileForm
          member={makeProfile({ attendance_response: "attending" })}
          initialReferrer={null}
          scopeToken="annual:2026"
          year={2026}
        />,
      );

      // Act
      fireEvent.click(screen.getByText("Save Profile"));

      // Assert
      expect(screen.queryByText("Attendance")).toBeNull();
      expect(screen.queryByText(/Will you be joining/)).toBeNull();
      expect(screen.queryByText(/2031/)).toBeNull();
      await waitFor(() => {
        expect(updateProfile).toHaveBeenCalledWith(
          expect.objectContaining({ attendance_response: undefined }),
          "annual:2026",
        );
      });
    });

    it("never shows attendance in the admin editor (no event name)", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} onSave={vi.fn()} />);

      expect(screen.queryByText("Yes, I'm attending!")).toBeNull();
    });
  });

  describe("container shipping fields", () => {
    it("renders container service field", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      expect(document.getElementById("container_service")).toBeTruthy();
    });

    it("allows changing container service", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const input = document.getElementById("container_service") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "Bequipped LA" } });
      await waitFor(() => {
        expect(input.value).toBe("Bequipped LA");
      });
    });

    it("allows changing container item count", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const input = document.getElementById("container_item_count") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "3" } });
      await waitFor(() => {
        expect(input.value).toBe("3");
      });
    });

    it("handles non-numeric container item count", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const input = document.getElementById("container_item_count") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "abc" } });
      await waitFor(() => {
        expect(input.value).toBe("0");
      });
    });

    it("allows changing container shipping notes", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const input = document.getElementById("container_shipping_notes") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "2 coolers" } });
      await waitFor(() => {
        expect(input.value).toBe("2 coolers");
      });
    });
  });

  describe("bike rental", () => {
    it("renders bike rental checkbox", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const checkbox = document.getElementById("wants_bike_rental") as HTMLInputElement;
      expect(checkbox).toBeTruthy();
      expect(checkbox.checked).toBe(false);
    });

    it("shows bike type options when bike rental is checked", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const checkbox = document.getElementById("wants_bike_rental") as HTMLInputElement;
      fireEvent.click(checkbox);
      await waitFor(() => {
        expect(screen.getByText("E-bike (electric)")).toBeTruthy();
        expect(screen.getByText("Regular pedal bike")).toBeTruthy();
      });
    });

    it("hides bike type options when bike rental is unchecked", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      expect(screen.queryByText("E-bike (electric)")).toBeNull();
    });

    it("allows selecting ebike type", async () => {
      render(<ProfileForm member={makeProfile({ wants_bike_rental: true })} initialReferrer={null} />);
      const ebikeRadio = screen.getByLabelText("E-bike (electric)") as HTMLInputElement;
      fireEvent.click(ebikeRadio);
      await waitFor(() => {
        expect(ebikeRadio.checked).toBe(true);
      });
    });

    it("allows selecting pedal bike type", async () => {
      render(<ProfileForm member={makeProfile({ wants_bike_rental: true })} initialReferrer={null} />);
      const pedalRadio = screen.getByLabelText("Regular pedal bike") as HTMLInputElement;
      fireEvent.click(pedalRadio);
      await waitFor(() => {
        expect(pedalRadio.checked).toBe(true);
      });
    });

    it("clears bike type preference when unchecking bike rental", async () => {
      render(
        <ProfileForm
          member={makeProfile({ wants_bike_rental: true, bike_type_preference: "ebike" })}
          initialReferrer={null}
        />,
      );
      const checkbox = document.getElementById("wants_bike_rental") as HTMLInputElement;
      fireEvent.click(checkbox);
      await waitFor(() => {
        expect(screen.queryByText("E-bike (electric)")).toBeNull();
      });
    });
  });

  describe("dietary restrictions", () => {
    it("renders dietary restriction checkboxes", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      expect(screen.getByLabelText("Vegan")).toBeTruthy();
      expect(screen.getByLabelText("Vegetarian")).toBeTruthy();
      expect(screen.getByLabelText("Gluten-free")).toBeTruthy();
      expect(screen.getByLabelText("No dietary restrictions or allergies")).toBeTruthy();
    });

    it("allows checking a dietary restriction", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const veganCheckbox = screen.getByLabelText("Vegan") as HTMLInputElement;
      fireEvent.click(veganCheckbox);
      await waitFor(() => {
        expect(veganCheckbox.checked).toBe(true);
      });
    });

    it("checking 'none' clears other dietary restrictions", async () => {
      render(
        <ProfileForm member={makeProfile({ dietaryRestrictions: ["vegan", "gluten_free"] })} initialReferrer={null} />,
      );

      const noneCheckbox = screen.getByLabelText("No dietary restrictions or allergies") as HTMLInputElement;
      fireEvent.click(noneCheckbox);

      await waitFor(() => {
        expect(noneCheckbox.checked).toBe(true);
        const veganCheckbox = screen.getByLabelText("Vegan") as HTMLInputElement;
        expect(veganCheckbox.checked).toBe(false);
      });
    });

    it("checking a restriction removes 'none'", async () => {
      render(<ProfileForm member={makeProfile({ dietaryRestrictions: ["none"] })} initialReferrer={null} />);

      const veganCheckbox = screen.getByLabelText("Vegan") as HTMLInputElement;
      fireEvent.click(veganCheckbox);

      await waitFor(() => {
        expect(veganCheckbox.checked).toBe(true);
        const noneCheckbox = screen.getByLabelText("No dietary restrictions or allergies") as HTMLInputElement;
        expect(noneCheckbox.checked).toBe(false);
      });
    });

    it("allows unchecking a dietary restriction", async () => {
      render(<ProfileForm member={makeProfile({ dietaryRestrictions: ["vegan"] })} initialReferrer={null} />);

      const veganCheckbox = screen.getByLabelText("Vegan") as HTMLInputElement;
      expect(veganCheckbox.checked).toBe(true);
      fireEvent.click(veganCheckbox);

      await waitFor(() => {
        expect(veganCheckbox.checked).toBe(false);
      });
    });

    it("renders other allergies field", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      expect(document.getElementById("other_allergies")).toBeTruthy();
    });

    it("allows changing other allergies text", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const input = document.getElementById("other_allergies") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "sesame" } });
      await waitFor(() => {
        expect(input.value).toBe("sesame");
      });
    });

    it("renders epipen checkbox", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const checkbox = document.getElementById("has_epipen") as HTMLInputElement;
      expect(checkbox).toBeTruthy();
    });

    it("allows toggling epipen checkbox", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const checkbox = document.getElementById("has_epipen") as HTMLInputElement;
      fireEvent.click(checkbox);
      await waitFor(() => {
        expect(checkbox.checked).toBe(true);
      });
    });
  });

  describe("preferences", () => {
    it("renders cook or clean preference select", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      expect(screen.getByLabelText("Cook or Clean Preference")).toBeTruthy();
    });

    it("allows changing cook or clean preference", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const select = screen.getByLabelText("Cook or Clean Preference") as HTMLSelectElement;
      fireEvent.change(select, { target: { value: "cook" } });
      await waitFor(() => {
        expect(select.value).toBe("cook");
      });
    });

    it("renders team interest checkboxes", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      expect(screen.getByText("Infrastructure")).toBeTruthy();
      expect(screen.getByText("Kitchen")).toBeTruthy();
      expect(screen.getByText("Power")).toBeTruthy();
      expect(screen.getByText("Entertainment")).toBeTruthy();
    });

    it("allows checking a team interest", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const infrastructureLabel = screen.getByText("Infrastructure").closest("label")!;
      const checkbox = infrastructureLabel.querySelector("input[type='checkbox']") as HTMLInputElement;
      fireEvent.click(checkbox);
      await waitFor(() => {
        expect(checkbox.checked).toBe(true);
      });
    });

    it("allows unchecking a team interest", async () => {
      render(<ProfileForm member={makeProfile({ teamInterests: ["infrastructure"] })} initialReferrer={null} />);
      const infrastructureLabel = screen.getByText("Infrastructure").closest("label")!;
      const checkbox = infrastructureLabel.querySelector("input[type='checkbox']") as HTMLInputElement;
      expect(checkbox.checked).toBe(true);
      fireEvent.click(checkbox);
      await waitFor(() => {
        expect(checkbox.checked).toBe(false);
      });
    });
  });

  describe("social media", () => {
    it("renders social media fields", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      expect(document.getElementById("social_instagram")).toBeTruthy();
      expect(document.getElementById("social_twitter")).toBeTruthy();
      expect(document.getElementById("social_tiktok")).toBeTruthy();
      expect(document.getElementById("social_facebook")).toBeTruthy();
    });

    it("allows changing instagram handle", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const input = document.getElementById("social_instagram") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "@myhandle" } });
      await waitFor(() => {
        expect(input.value).toBe("@myhandle");
      });
    });

    it("allows changing twitter handle", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const input = document.getElementById("social_twitter") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "@twitterme" } });
      await waitFor(() => {
        expect(input.value).toBe("@twitterme");
      });
    });

    it("allows changing tiktok handle", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const input = document.getElementById("social_tiktok") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "@tiktokme" } });
      await waitFor(() => {
        expect(input.value).toBe("@tiktokme");
      });
    });

    it("allows changing facebook", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const input = document.getElementById("social_facebook") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "facebook.com/me" } });
      await waitFor(() => {
        expect(input.value).toBe("facebook.com/me");
      });
    });

    it("renders show socials checkbox", () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const checkbox = document.getElementById("show_socials_in_directory") as HTMLInputElement;
      expect(checkbox).toBeTruthy();
      expect(checkbox.checked).toBe(false);
    });

    it("allows toggling show socials in directory", async () => {
      render(<ProfileForm member={makeProfile()} initialReferrer={null} />);
      const checkbox = document.getElementById("show_socials_in_directory") as HTMLInputElement;
      fireEvent.click(checkbox);
      await waitFor(() => {
        expect(checkbox.checked).toBe(true);
      });
    });
  });

  describe("directory preview name display", () => {
    it("shows playa name only when directory_name_display is playa_name", () => {
      render(
        <ProfileForm
          member={makeProfile({ playaName: "Sparkle", directoryNameDisplay: "playa_name" })}
          initialReferrer={null}
        />,
      );
      // The preview card should show playa name
      expect(screen.getByText("Sparkle")).toBeTruthy();
    });

    it("shows both name and playa name when directory_name_display is both", () => {
      render(
        <ProfileForm
          member={makeProfile({
            firstName: "Jane",
            lastName: "Doe",
            playaName: "Sparkle",
            directoryNameDisplay: "both",
          })}
          initialReferrer={null}
        />,
      );
      expect(screen.getByText('Jane D. "Sparkle"')).toBeTruthy();
    });

    it("falls back to short name when playa name is empty for playa_name display", () => {
      render(
        <ProfileForm
          member={makeProfile({
            firstName: "Jane",
            lastName: "Doe",
            playaName: "",
            directoryNameDisplay: "playa_name",
          })}
          initialReferrer={null}
        />,
      );
      expect(screen.getByText("Jane D.")).toBeTruthy();
    });

    it("shows single name when only one name part exists", () => {
      render(<ProfileForm member={makeProfile({ firstName: "Jane", lastName: "" })} initialReferrer={null} />);
      expect(screen.getByText("Jane")).toBeTruthy();
    });
  });
});
