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
  profile_userId?: { id: string; name: string | null; email: string | null; phone: string | null } | null;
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
  };
}
