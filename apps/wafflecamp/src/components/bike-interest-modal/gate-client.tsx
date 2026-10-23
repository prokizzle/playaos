"use client";

import { usePathname } from "next/navigation";

import type { BikeInterestFormActions } from "@/app/(portal)/member/bike-interest/bike-interest-form";

import { BikeInterestModal } from "./bike-interest-modal";

interface BikeInterestModalClientProps {
  initial: { wants_bike_rental: boolean | null; bike_type_preference: string | null } | null;
  actions: BikeInterestFormActions;
}

/**
 * Client wrapper that suppresses the modal on the dedicated survey route to
 * avoid double-rendering the form when members follow the nudge email link.
 */
export function BikeInterestModalClient({ initial, actions }: BikeInterestModalClientProps) {
  const pathname = usePathname();
  if (pathname === "/member/bike-interest") return null;
  return <BikeInterestModal isOpen initial={initial} actions={actions} />;
}
