import { render } from "@react-email/render";
import { expect } from "vitest";

export async function renderEmail(element: React.ReactElement): Promise<string> {
  return render(element);
}

export function expectEmailContains(html: string, values: string[]): void {
  for (const value of values) {
    expect(html).toContain(value);
  }
}
