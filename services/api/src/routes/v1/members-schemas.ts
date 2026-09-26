import { z } from "@hono/zod-openapi";

export const MemberSchema = z
  .object({
    id: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    name: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable().optional(),
    role: z.string().nullable(),
    status: z.string().nullable(),
    orgId: z.string(),
    createdAt: z.string().nullable(),
    bio: z.string().nullable().optional(),
    playaName: z.string().nullable().optional(),
    socialMedia: z.record(z.string(), z.unknown()).nullable().optional(),
    showSocialsInDirectory: z.boolean().optional(),
    profilePhotoPath: z.string().nullable().optional(),
    emergencyContactName: z.string().nullable().optional(),
    emergencyContactRelationship: z.string().nullable().optional(),
    emergencyContactPhone: z.string().nullable().optional(),
    yearJoined: z.number().int().nullable().optional(),
    adminRoles: z.array(z.string()).nullable().optional(),
    isDeveloper: z.boolean().nullable().optional(),
  })
  .openapi("Member");

export const MembersErrorSchema = z
  .object({
    error: z.string(),
    code: z.string(),
  })
  .openapi("MembersError");

export const AdminNotificationPrefsSchema = z
  .object({
    applications: z.boolean(),
    payments: z.boolean(),
    shifts: z.boolean(),
    logistics: z.boolean(),
  })
  .openapi("AdminNotificationPrefs");

export const MemberPreferencesSchema = z
  .object({
    emailMarketingOptIn: z.boolean(),
    adminNotifications: AdminNotificationPrefsSchema.optional(),
  })
  .openapi("MemberPreferences");

export const MemberPreferencesUpdateSchema = z
  .object({
    emailMarketingOptIn: z.boolean(),
    adminNotifications: AdminNotificationPrefsSchema.optional(),
  })
  .openapi("MemberPreferencesUpdate");
