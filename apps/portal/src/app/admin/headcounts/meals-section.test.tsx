import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { type DailyHeadcountRow, MealsSection } from "./meals-section";

function day(dateValue: string, totalPresent: number): DailyHeadcountRow {
  return { dateValue, totalPresent, vegans: 0, vegetarians: 0, glutenFree: 0, dairyFree: 0, nutAllergies: 0 };
}

const EVENT_A = [day("2026-08-20", 11), day("2026-08-21", 22)];
const EVENT_B = [day("2027-08-19", 33), day("2027-08-20", 44)];

function selectedValue(): string {
  return (screen.getByLabelText("Day") as HTMLSelectElement).value;
}

describe("MealsSection", () => {
  it("starts on the first day", () => {
    render(<MealsSection days={EVENT_A} />);

    expect(selectedValue()).toBe("2026-08-20");
    expect(screen.getAllByText("11")).not.toHaveLength(0);
  });

  it("falls back to the new first day when the rows change to another event", () => {
    const { rerender } = render(<MealsSection days={EVENT_A} />);
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-08-21" } });
    expect(selectedValue()).toBe("2026-08-21");

    rerender(<MealsSection days={EVENT_B} />);

    expect(selectedValue()).toBe("2027-08-19");
    expect(screen.getAllByText("33")).not.toHaveLength(0);
    expect(screen.queryByText("No headcount data available.")).toBeNull();
  });

  it("keeps a picked day that is still in the new rows", () => {
    const { rerender } = render(<MealsSection days={EVENT_A} />);
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-08-21" } });

    rerender(<MealsSection days={[...EVENT_A, day("2026-08-22", 55)]} />);

    expect(selectedValue()).toBe("2026-08-21");
  });
});
