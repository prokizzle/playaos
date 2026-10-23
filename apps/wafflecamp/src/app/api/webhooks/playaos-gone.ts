import { NextResponse } from "next/server";

import { logWarning } from "@/lib/errors/logger";
import { globalBackend } from "@/lib/playaos/flag";

/**
 * Where an inbound event lands once PlayaOS owns the data. `path` is relative to
 * the PlayaOS portal app (`playa-os-portal`), served on the camp host
 * `{slug}.playaos.app`. `null` means PlayaOS has no equivalent endpoint.
 */
export interface PlayaosOwner {
  path: string | null;
  note: string;
}

export const PLAYAOS_OWNERS = {
  givebutter: {
    path: "/api/webhooks/givebutter",
    note: "Point the Givebutter webhook at https://{slug}.playaos.app/api/webhooks/givebutter; PlayaOS verifies it with the per-camp signing secret.",
  },
  resend: {
    path: "/api/webhooks/resend",
    note: "Point the Resend webhook at the PlayaOS portal's /api/webhooks/resend.",
  },
  ses: {
    path: null,
    note: "PlayaOS sends mail through Resend only; it has no SES/SNS endpoint. Remove the SNS subscription.",
  },
} as const satisfies Record<string, PlayaosOwner>;

export type PlayaosOwnedEvent = keyof typeof PLAYAOS_OWNERS;

/**
 * Returns 410 Gone when `PLAYAOS_BACKEND=playaos` (ADR-086/095), and `null`
 * under `legacy`, meaning the route should proceed unchanged.
 *
 * Callers authenticate the request first (signature / SNS origin, which needs
 * only env secrets, never the legacy database), so an unauthenticated caller
 * cannot learn the backend state, then call this before any legacy read or
 * write. 410 is deliberate: a 2xx would make the provider drop events that
 * PlayaOS never received, while a failure keeps them retrying and visible in
 * the provider dashboard until the runbook repoints the webhook. The body names
 * the PlayaOS endpoint that now owns the event.
 */
export function goneForPlayaosBackend(event: PlayaosOwnedEvent): NextResponse | null {
  const backend = globalBackend();
  if (backend !== "playaos") {
    return null;
  }
  const owner = PLAYAOS_OWNERS[event];
  logWarning("Legacy endpoint hit while PlayaOS backend is active", {
    action: `webhook:${event}`,
    extra: { event: "legacy_endpoint_gone", reason: "backend=playaos", backend, playaosPath: owner.path },
  });
  return NextResponse.json(
    {
      error: "Gone",
      reason: "backend=playaos",
      event,
      playaosEndpoint: owner.path,
      message: owner.note,
    },
    { status: 410 },
  );
}
