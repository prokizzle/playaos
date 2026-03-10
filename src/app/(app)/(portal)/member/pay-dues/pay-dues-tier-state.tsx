"use client";

import { useEffect } from "react";

import type { DuesTier } from "@/lib/content";

import { usePayDuesTierStore } from "./pay-dues-tier-store";

interface PayDuesTierStateProps {
  userId: string;
  initialTier: DuesTier | null;
  children: React.ReactNode;
}

/**
 * Root-level state initialization for selected tier.
 * Initializes Zustand store with userId and initial tier from server.
 */
export function PayDuesTierState({ userId, initialTier, children }: PayDuesTierStateProps) {
  const setUserId = usePayDuesTierStore((state) => state.setUserId);
  const setInitialTier = usePayDuesTierStore((state) => state.setInitialTier);

  useEffect(() => {
    setUserId(userId);
  }, [userId, setUserId]);

  useEffect(() => {
    setInitialTier(initialTier);
  }, [initialTier, setInitialTier]);

  return <>{children}</>;
}
