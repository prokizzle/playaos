"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useRef } from "react";

export interface RememberEventSelectionActions {
  rememberEventSelection: (value: string) => Promise<void>;
}

/**
 * Remembers the link's event once the page rendered under it (#2509 review): the read already
 * succeeded, so the cookie never keeps a pair the API rejects. Renders nothing.
 *
 * Each selection is submitted once. Setting the cookie re-renders the page, which passes a new
 * `actions` object; keying the effect on the selection string, not on `actions`, keeps that
 * re-render from submitting again.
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
      Sentry.captureException(error, { tags: { kind: "playaos", op: "rememberEventSelection" } });
    });
  }, [value]);
  return null;
}
