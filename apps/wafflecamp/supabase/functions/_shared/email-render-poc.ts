// POC: prove that React Email templates render in a Deno Edge Function.
// Outcome decides whether Phase 1 step 4b uses direct imports or producer-rendered HTML strings.

import { render } from "https://esm.sh/@react-email/render@2.0.8";
import React from "https://esm.sh/react@18.3.1";

const POC_HTML_PREVIEW_LENGTH = 200;

const TestEmail = () =>
  React.createElement(
    "html",
    null,
    React.createElement(
      "body",
      null,
      React.createElement("h1", null, "Payment received"),
      React.createElement("p", null, "Thanks for your $400 payment."),
    ),
  );

export const runPoc = async (): Promise<
  { ok: boolean; html?: string; error?: string }
> => {
  try {
    const html = await render(React.createElement(TestEmail));
    return { ok: true, html: html.slice(0, POC_HTML_PREVIEW_LENGTH) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
};
