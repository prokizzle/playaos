"use client";

import { useLayoutEffect, useRef, useState, useTransition } from "react";

export type AdminRecordActionResult = { ok: true } | { ok: false; error: string };

/** Coordinates one record's writes; acknowledged or ambiguous writes require a canonical read. */
export function useAdminRecordAction({ ownerKey, reload }: { ownerKey: string; reload: () => Promise<void> }) {
  const owner = useRef({ key: ownerKey });
  const active = useRef<object | null>(null);
  const locked = useRef(false);
  const mounted = useRef(true);
  const latestReload = useRef(reload);
  const [busy, setBusy] = useState(false);
  const [transitionPending, startTransition] = useTransition();
  const [needsReload, setNeedsReload] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useLayoutEffect(() => {
    latestReload.current = reload;
    if (owner.current.key !== ownerKey) {
      owner.current = { key: ownerKey };
      active.current = null;
      locked.current = false;
      setBusy(false);
      setNeedsReload(false);
      setError(null);
      setSaved(false);
    }
  });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current = null;
    };
  }, []);

  async function run(operation?: () => Promise<AdminRecordActionResult>): Promise<AdminRecordActionResult> {
    if (active.current || (operation && locked.current))
      return { ok: false, error: "Refresh this record before another action." };
    const token = {};
    const capturedOwner = owner.current;
    const read = latestReload.current;
    const current = () => mounted.current && owner.current === capturedOwner && active.current === token;
    active.current = token;
    setBusy(true);
    setError(null);
    let acknowledged = operation ? false : saved;
    if (operation) setSaved(false);
    try {
      if (operation) {
        const result = await operation();
        if (!current()) return { ok: false, error: "The selected record changed." };
        if (!result.ok) {
          locked.current = true;
          setNeedsReload(true);
          setError(result.error);
          return result;
        }
        acknowledged = true;
        locked.current = true;
        setSaved(true);
        setNeedsReload(true);
      }
      await read();
      if (!current()) return { ok: false, error: "The selected record changed." };
      locked.current = false;
      setNeedsReload(false);
      return { ok: true };
    } catch (cause) {
      if (!current()) return { ok: false, error: "The selected record changed." };
      const message = cause instanceof Error ? cause.message : "The action could not be confirmed.";
      locked.current = true;
      setNeedsReload(true);
      setError(acknowledged ? `Changes saved, but refresh failed: ${message}` : message);
      return operation && acknowledged ? { ok: true } : { ok: false, error: message };
    } finally {
      if (current()) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  function begin(operation?: () => Promise<AdminRecordActionResult>): Promise<AdminRecordActionResult> {
    return new Promise((resolve) => {
      startTransition(async () => {
        resolve(await run(operation));
      });
    });
  }
  return {
    busy: (busy || transitionPending) && active.current !== null && owner.current.key === ownerKey,
    needsReload,
    error,
    saved,
    execute: (operation: () => Promise<AdminRecordActionResult>) => begin(operation),
    retryRead: () => begin(),
  };
}
