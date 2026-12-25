/**
 * Core Web Vitals reporter for Axiom (replaces `next-axiom`'s `<AxiomWebVitals />`). Render it once in a
 * root layout. Metrics go through the app's `/api/axiom` proxy route. Renders nothing, and registers no
 * observers, unless `NEXT_PUBLIC_AXIOM_ENABLED=true`.
 */
"use client";

import { createElement } from "react";

import { createWebVitalsComponent } from "@axiomhq/react";

import { readBrowserConfig } from "./config";
import { axiomLogger } from "./logger";

const WebVitalsReporter = createWebVitalsComponent(axiomLogger);

// Read from the inlined NEXT_PUBLIC_ value so the server render and the browser agree.
const ENABLED = readBrowserConfig().enabled;

export function AxiomWebVitals() {
  return ENABLED ? createElement(WebVitalsReporter) : null;
}
