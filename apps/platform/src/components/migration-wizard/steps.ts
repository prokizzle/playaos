export interface WizardStep {
  id: string;
  label: string;
  description: string;
}

/**
 * The migration steps. Plain data (no "use client") so the server page and tests can import it
 * without pulling client code into the RSC graph. `map-fields` sits between `connect` and
 * `inspect` — a dry-run preview is meaningless until a source→target mapping exists to preview through.
 */
export const STEPS: readonly WizardStep[] = [
  { id: "connect", label: "Connect", description: "Provide the source Supabase project credentials." },
  { id: "map-fields", label: "Map fields", description: "Map the source columns onto the PlayaOS schema." },
  { id: "inspect", label: "Inspect", description: "Preview a dry run of what will be imported." },
  { id: "map-users", label: "Map users", description: "Resolve source accounts to PlayaOS identities." },
  { id: "execute", label: "Execute", description: "Run the migration with live progress." },
  { id: "verify", label: "Verify", description: "Confirm the imported data after migration." },
] as const;

export const STEP_COUNT = STEPS.length;
