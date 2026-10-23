/**
 * CMS / content helpers
 *
 * Payload has been removed. This legacy portal-content abstraction currently
 * returns in-app fallbacks (e.g. @/lib/content). Marketing content already
 * uses Sanity via @/lib/sanity; this layer could be wired to Sanity later
 * if portal content moves there too.
 */

// ---------------------------------------------------------------------------
// Types (kept for consumers)
// ---------------------------------------------------------------------------

export interface CmsCampInfo {
  campOverview?: { tagline?: string | null; description?: string | null } | null;
  campEvents?: { name: string; day: string; description?: string | null }[] | null;
  shiftExpectations?: {
    summary?: string | null;
    requirements?: { name: string; duration?: string | null; description?: string | null }[] | null;
    additionalWays?: { text: string }[] | null;
  } | null;
  campAmenities?: { name: string; icon?: string | null }[] | null;
  duesTiers?:
    | {
        tierId: string;
        name: string;
        amount: number;
        guideline?: string | null;
        description?: string | null;
      }[]
    | null;
  duesInfo?: {
    minAmount?: number | null;
    maxAmount?: number | null;
    whatItCovers?: { item: string }[] | null;
    nonprofitNote?: string | null;
    scholarshipNote?: string | null;
  } | null;
  rvFees?: {
    description?: string | null;
    options?: { amps: number; amount: number; description?: string | null }[] | null;
    warning?: string | null;
  } | null;
  givebutterCheckoutHelp?: {
    title?: string | null;
    steps?: { text: string }[] | null;
    rvNote?: string | null;
    scholarshipReminder?: string | null;
  } | null;
}

export interface CmsOnboardingStep {
  stepId: string;
  title: string;
  description?: string | null;
  tier: "critical" | "recommended" | "optional";
  actionUrl?: string | null;
  actionLabel?: string | null;
  isExternal?: boolean | null;
  icon?: string | null;
}

// ---------------------------------------------------------------------------
// Camp info — returns null; callers use @/lib/content fallbacks
// ---------------------------------------------------------------------------

export async function getCampInfo(): Promise<CmsCampInfo | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Onboarding steps — returns []; dashboard uses defaultSuggestions
// ---------------------------------------------------------------------------

export async function getOnboardingSteps(): Promise<CmsOnboardingStep[]> {
  return [];
}

// ---------------------------------------------------------------------------
// Static pages (terms, privacy) — return null; pages render fallback content
// ---------------------------------------------------------------------------

export interface CmsPage {
  title: string;
  content: unknown;
}

export async function getPageBySlug(_slug: string): Promise<CmsPage | null> {
  return null;
}

// ---------------------------------------------------------------------------
// Unused Payload collections — stubs for any remaining references
// ---------------------------------------------------------------------------

export async function getBlogPosts(_options?: {
  category?: string;
  limit?: number;
  page?: number;
}): Promise<{ posts: unknown[]; totalPages: number; totalDocs: number; page: number }> {
  return { posts: [], totalPages: 0, totalDocs: 0, page: 1 };
}

export async function getPostBySlug(_slug: string): Promise<unknown | null> {
  return null;
}

export async function getGuidesByCategory(_category: string): Promise<unknown[]> {
  return [];
}

export async function getAllGuides(): Promise<Record<string, unknown[]>> {
  return {};
}

export async function getGuideBySlug(_slug: string): Promise<unknown | null> {
  return null;
}

export async function getMemberContent(_options?: {
  contentType?: string;
  visibleTo?: "all-members" | "admins" | "current-year";
}): Promise<unknown[]> {
  return [];
}
