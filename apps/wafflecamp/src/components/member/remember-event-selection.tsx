"use client";

import { useEffect, useRef } from "react";

import { logError } from "@/lib/errors/logger";

export interface RememberEventSelectionActions {
  rememberEventSelection: (value: string) => Promise<void>;
}

/**
 * Remembers the link's event once the shell rendered under it (#2509 review): the read already
 * succeeded, so the cookie never keeps a pair the API rejects. Renders nothing.
 *
 * Each selection is submitted once. Setting the cookie re-renders the layout, which passes a new
 * `actions` object; keying the effect on the selection string, not on `actions`, keeps that
 * re-render from submitting again.
 */
export function RememberEventSelection({ value, actions }: { value: string; actions: RememberEventSelectionActions }) {
  useSubmitOnce(value, actions.rememberEventSelection, "RememberEventSelection");
  return null;
}

export interface ForgetEventSelectionActions {
  forgetEventSelection: (value: string) => Promise<void>;
}

/**
 * Clears a remembered event the API refused (#2509 review round 4): the shell already rendered the
 * default scope, so the next request should too. Cookies cannot be written while a layout renders,
 * hence the action after hydration. Renders nothing.
 */
export function ForgetEventSelection({ value, actions }: { value: string; actions: ForgetEventSelectionActions }) {
  useSubmitOnce(value, actions.forgetEventSelection, "ForgetEventSelection");
  return null;
}

function useSubmitOnce(value: string, submit: (value: string) => Promise<void>, action: string): void {
  const submitted = useRef<string | null>(null);
  const latestSubmit = useRef(submit);
  // Declared first, so it runs before the submit below on every commit.
  useEffect(() => {
    latestSubmit.current = submit;
  });
  useEffect(() => {
    if (submitted.current === value) return;
    submitted.current = value;
    latestSubmit.current(value).catch((error: unknown) => {
      logError(error, { action });
    });
  }, [value, action]);
}

/**
 * Clears a remembered event the API refused, then opens `href` (#2509 review, r4561183856). For a page
 * that only links out to the portal: a server redirect would leave the layout's `ForgetEventSelection`
 * unmounted, so the stale cookie would survive and every visit would recover again. `href` is built
 * from the recovered default scope, so it is opened even if clearing fails; the next visit then
 * recovers the same way. Renders a status line while the action runs.
 */
export function ForgetEventSelectionThenOpen({
  value,
  href,
  actions,
}: {
  value: string;
  href: string;
  actions: ForgetEventSelectionActions;
}) {
  const started = useRef(false);
  const latestForget = useRef(actions.forgetEventSelection);
  useEffect(() => {
    latestForget.current = actions.forgetEventSelection;
  });
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    latestForget
      .current(value)
      .catch((error: unknown) => {
        logError(error, { action: "ForgetEventSelectionThenOpen" });
      })
      .finally(() => {
        window.location.replace(href);
      });
  }, [value, href]);
  return (
    <p role="status" className="alert">
      Opening the payment page…
    </p>
  );
}
