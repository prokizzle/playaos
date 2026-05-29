"use client";

import type { ComponentProps } from "react";

import { useRouter } from "next/navigation";

import { CrowdedPanel } from "./crowded-panel";
import { GivebutterPanel } from "./givebutter-panel";
import { WebhooksPanel } from "./webhooks-panel";

// Thin client wrappers that supply `router.refresh()` as the panels' `onChanged`
// callback so a successful mutation re-renders the server component and refreshes
// the panel's `initial`/`endpoints` props (the page is a server component and
// cannot pass a router callback directly).

export function GivebutterPanelSection(props: Omit<ComponentProps<typeof GivebutterPanel>, "onChanged">) {
  const router = useRouter();
  return <GivebutterPanel {...props} onChanged={() => router.refresh()} />;
}

export function WebhooksPanelSection(props: Omit<ComponentProps<typeof WebhooksPanel>, "onChanged">) {
  const router = useRouter();
  return <WebhooksPanel {...props} onChanged={() => router.refresh()} />;
}

export function CrowdedPanelSection(props: Omit<ComponentProps<typeof CrowdedPanel>, "onChanged">) {
  const router = useRouter();
  return <CrowdedPanel {...props} onChanged={() => router.refresh()} />;
}
