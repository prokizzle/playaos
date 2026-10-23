// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import ErrorPage from "./error";

afterEach(cleanup);

it("retries the current route after a server failure instead of navigating away", () => {
  const retry = vi.fn();
  render(<ErrorPage error={new Error("Identity unavailable")} retry={retry} />);
  fireEvent.click(screen.getByRole("button", { name: "Retry this page" }));
  expect(retry).toHaveBeenCalledOnce();
  expect(screen.queryByRole("link")).toBeNull();
});
