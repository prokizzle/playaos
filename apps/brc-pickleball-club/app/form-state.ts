// Form state types + initial-state constants. Kept here, NOT in app/actions.ts,
// because a "use server" file may only export async functions — exporting a
// const object from app/actions.ts triggers a Next.js flight-loader error
// at module load. See: https://nextjs.org/docs/messages/invalid-use-server-value

export type InterestFormState = {
  status: "idle" | "success" | "error";
  message: string;
  errors?: Record<string, string>;
  // Echoed back on success so the client can identify the applicant in
  // PostHog (the server already captured the event; client adds person
  // identity so funnels stitch across sessions). City is pinned to the
  // person record for geographic cohort analysis.
  applicantEmail?: string;
  applicantCity?: string;
};

export const initialInterestState: InterestFormState = {
  status: "idle",
  message: "",
};

