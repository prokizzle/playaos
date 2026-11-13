"use client";

import { useEffect, useRef } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";

export interface RememberEventSelectionActions {
  rememberEventSelection: (value: string) => Promise<void>;
}

/**
 * Remembers the link's selection once the member shell rendered ready under it
 * (playa-0i3qp.11.124): the read already succeeded, so the cookie never keeps a selection the
 * scope rejected. `value` is an event ID, `year:<Y>`, or `""` to clear. Renders nothing.
 *
 * Each value is submitted once. Setting the cookie re-renders the layout, which passes a new
 * `actions` object; keying the effect on the value, not on `actions`, keeps that re-render from
 * submitting again.
 */
export function RememberEventSelection({ value, actions }: { value: string; actions: RememberEventSelectionActions }) {
  const submitted = useRef<string | null>(null);
  const latestActions = useRef(actions);
  // Declared first, so it runs before the submit below on every commit.
  useEffect(() => {
    latestActions.current = actions;
  });
  useEffect(() => {
    if (submitted.current === value) return;
    submitted.current = value;
    latestActions.current.rememberEventSelection(value).catch((error: unknown) => {
      logError(error, { action: "RememberEventSelection" });
    });
  }, [value]);
  return null;
}
