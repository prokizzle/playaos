import { getApplicationWorkflowCapabilities } from "@playa-os/portal-data/applications/workflow-capabilities";

export interface ApplicationPresenterSource {
  id: string;
  userId: string;
  orgId: string;
  status: string | null;
  year: number;
  createdAt: string | null;
  updatedAt: string | null;
  email?: string | null;
  firstName?: string | null;
  submittedAt?: string | null;
  whyJoin?: string | null;
  howHeard?: string | null;
  shelterType?: string | null;
  burningManBefore?: boolean | null;
  customFields?: unknown;
  profile_userId?: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    /** Applicant birthday, admin detail only (PLA-1332). */
    birthday?: string | null;
  } | null;
  /** Referrer profile (PLA-1322 admin shape). */
  profile_referredByUserId?: { id: string; name: string | null } | null;
  // Admin-managed interview state (PLA-1332). Application rows only; never
  // emitted by the member-safe `presentApplication`.
  socials?: string | null;
  interviewerNotes?: unknown;
  interviewRedFlags?: unknown;
  // Application form + decision fields (PLA-1189). This presenter serves both
  // the member-scoped and admin GET /applications, so it intentionally omits
  // admin-managed metadata (tags, referredByUserId, assignedInterviewerId,
  // reviewedAt) that a member must not see about their own application.
  draftStep?: number | null;
  burningManExperience?: string | null;
  shelterMates?: string | null;
  ticketStatus?: string | null;
  buildAvailable?: boolean | null;
  buildArrival?: string | null;
  buildSkills?: string | null;
  strikeAvailable?: boolean | null;
  strikeDeparture?: string | null;
  strikeHelp?: string | null;
  agreesToPrinciples?: boolean | null;
  interviewScheduledAt?: string | null;
  interviewedAt?: string | null;
  decision?: string | null;
  rejectionReason?: string | null;
  // Admin-managed metadata (PLA-1269). Never emitted by `presentApplication`
  // (member-safe); only by `presentApplicationAdmin`.
  tags?: string[] | null;
  referredByUserId?: string | null;
  assignedInterviewerId?: string | null;
  reviewedAt?: string | null;
}

export function presentApplication(app: ApplicationPresenterSource) {
  const name = app.profile_userId?.name ?? null;

  return {
    id: app.id,
    userId: app.userId,
    orgId: app.orgId,
    status: app.status,
    year: app.year,
    createdAt: app.createdAt,
    updatedAt: app.updatedAt,
    email: app.profile_userId?.email ?? app.email ?? null,
    firstName: app.firstName ?? name?.split(" ")[0] ?? null,
    lastName: name ? name.split(" ").slice(1).join(" ") || null : null,
    submittedAt: app.submittedAt ?? null,
    whyJoin: app.whyJoin ?? null,
    howHeard: app.howHeard ?? null,
    shelterType: app.shelterType ?? null,
    burningManBefore: app.burningManBefore ?? null,
    customFields: (app.customFields as Record<string, unknown> | null) ?? null,
    draftStep: app.draftStep ?? null,
    burningManExperience: app.burningManExperience ?? null,
    shelterMates: app.shelterMates ?? null,
    ticketStatus: app.ticketStatus ?? null,
    buildAvailable: app.buildAvailable ?? null,
    buildArrival: app.buildArrival ?? null,
    buildSkills: app.buildSkills ?? null,
    strikeAvailable: app.strikeAvailable ?? null,
    strikeDeparture: app.strikeDeparture ?? null,
    strikeHelp: app.strikeHelp ?? null,
    agreesToPrinciples: app.agreesToPrinciples ?? null,
    interviewScheduledAt: app.interviewScheduledAt ?? null,
    interviewedAt: app.interviewedAt ?? null,
    decision: app.decision ?? null,
    rejectionReason: app.rejectionReason ?? null,
  };
}

/**
 * Admin-scoped application detail/list (PLA-1269, PLA-1322, PLA-1332). Adds the
 * admin-managed metadata — applicant phone + birthday, referrer, socials,
 * interviewer notes and red flags — that `presentApplication` (shared by the
 * member-scoped GET) must not expose.
 */
export function presentApplicationAdmin(app: ApplicationPresenterSource, canWrite = false) {
  const referrer = app.profile_referredByUserId;
  return {
    ...presentApplication(app),
    workflowCapabilities: getApplicationWorkflowCapabilities({
      status: app.status,
      agreesToPrinciples: app.agreesToPrinciples,
      canWrite,
    }),
    phone: app.profile_userId?.phone ?? null,
    birthday: app.profile_userId?.birthday ?? null,
    referrer: referrer ? { id: referrer.id, name: referrer.name } : null,
    socials: app.socials ?? null,
    interviewerNotes: (app.interviewerNotes as unknown[] | null) ?? [],
    interviewRedFlags: (app.interviewRedFlags as unknown[] | null) ?? [],
    tags: app.tags ?? [],
    referredByUserId: app.referredByUserId ?? null,
    assignedInterviewerId: app.assignedInterviewerId ?? null,
    reviewedAt: app.reviewedAt ?? null,
  };
}
