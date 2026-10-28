import { z } from 'zod';
import { api } from '@/lib/api';
import type { DashboardResponse } from '@/types/member';

const text = z.string().nullable().optional();
const schema = z.object({
  year: z.number().int(),
  failedSections: z.array(
    z.enum(['profile', 'payment', 'documents', 'shelter', 'shifts', 'dates']),
  ),
  profile: z.object({
    id: z.string().min(1),
    name: text,
    email: text,
    role: text,
    status: text,
    playaName: text,
    homeCity: text,
    profilePhotoUrl: text,
    isAttendingThisYear: z.boolean(),
  }),
  hasPaidBaseDues: z.boolean(),
  payment: z
    .object({
      status: text,
      amountOwed: z.number().nullable(),
      amountPaid: z.number().nullable(),
      remaining: z.number().nullable(),
    })
    .nullable(),
  shelter: z.object({ id: z.string(), name: text, type: z.string() }).nullable(),
  upcomingShifts: z.array(
    z.object({
      id: z.string(),
      date: z.string(),
      startTime: z.string(),
      endTime: z.string(),
      type: text,
    }),
  ),
  unsignedDocumentsCount: z.number().int().nonnegative(),
  importantDates: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      date: z.string(),
      description: text,
      category: text,
    }),
  ),
  referralLink: text,
});

export async function fetchDashboard(dateFrom: string): Promise<DashboardResponse> {
  const response = schema.parse(
    await api.get<unknown>(`/api/member/dashboard?${new URLSearchParams({ dateFrom })}`),
  );
  return {
    profile: {
      id: response.profile.id,
      name: response.profile.name ?? undefined,
      email: response.profile.email ?? undefined,
      role: response.profile.role ?? undefined,
      status: response.profile.status ?? undefined,
      playaName: response.profile.playaName ?? undefined,
      homeCity: response.profile.homeCity ?? undefined,
      profilePhotoUrl: response.profile.profilePhotoUrl ?? undefined,
      isAttendingThisYear: response.profile.isAttendingThisYear,
    },
    hasPaidBaseDues: response.hasPaidBaseDues,
    payment: response.payment
      ? {
          status: response.payment.status ?? undefined,
          amountOwed: response.payment.amountOwed ?? undefined,
          amountPaid: response.payment.amountPaid ?? undefined,
          remaining: response.payment.remaining ?? undefined,
        }
      : undefined,
    shelter: response.shelter
      ? { ...response.shelter, name: response.shelter.name ?? undefined }
      : undefined,
    upcomingShifts: response.upcomingShifts.map((row) => ({ ...row, type: row.type ?? undefined })),
    unsignedDocumentsCount: response.unsignedDocumentsCount,
    importantDates: response.importantDates.map((row) => ({
      ...row,
      description: row.description ?? undefined,
      category: row.category ?? undefined,
    })),
    referralLink: response.referralLink ?? '',
    failedSections: new Set(response.failedSections),
  };
}
