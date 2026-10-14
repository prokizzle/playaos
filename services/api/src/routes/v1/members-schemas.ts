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
    burningManBefore: z.boolean().nullable().optional(),
    // Admin-only projection (PLA-1312): present only when the caller is an admin.
    // The camp's admin member editor edits the whole profile row; these are the
    // editable fields the curated member shape omits. No credentials are included.
    referredByUserId: z.string().nullable().optional(),
    birthday: z.string().nullable().optional(),
    dietaryRestrictions: z.array(z.string()).nullable().optional(),
    otherAllergies: z.string().nullable().optional(),
    hasEpipen: z.boolean().nullable().optional(),
    tshirtSize: z.string().nullable().optional(),
    teamInterests: z.array(z.string()).nullable().optional(),
    homeCity: z.string().nullable().optional(),
    directoryNameDisplay: z.string().nullable().optional(),
    isTestAccount: z.boolean().optional(),
    // Display-safe 747-alumni flag carried on every summary (PLA-1189).
    is747Alumni: z.boolean().optional(),
    // List enrichment (PLA-1312): camp-year history, this year's attendance, and
    // shelter state. `yearsAttended`/`attendanceResponse` are on every summary;
    // `invitedAt` and the shelter fields are the admin list projection.
    yearsAttended: z.array(z.number().int()).optional(),
    attendanceResponse: z.string().nullable().optional(),
    invitedAt: z.string().nullable().optional(),
    shelterWizardDone: z.boolean().nullable().optional(),
    shelterAssignmentStatus: z.enum(["confirmed", "pending"]).nullable().optional(),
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
    shiftCoverageAlerts: z.boolean(),
  })
  .openapi("AdminNotificationPrefs");

export const MemberPreferencesSchema = z
  .object({
    emailMarketingOptIn: z.boolean(),
    adminNotifications: AdminNotificationPrefsSchema.optional(),
  })
  .openapi("MemberPreferences");

const AdminNotificationPrefsPatchSchema = AdminNotificationPrefsSchema.partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: "adminNotifications cannot be empty" });

export const MemberPreferencesUpdateSchema = z
  .object({
    emailMarketingOptIn: z.boolean().optional(),
    adminNotifications: AdminNotificationPrefsPatchSchema.optional(),
  })
  .strict()
  .refine((value) => value.emailMarketingOptIn !== undefined || value.adminNotifications !== undefined, {
    message: "Preferences cannot be empty",
  })
  .openapi("MemberPreferencesUpdate");

export const MemberDeviceSchema = z
  .object({
    id: z.string(),
    token: z.string(),
    platform: z.string(),
    environment: z.string(),
    isActive: z.boolean(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .openapi("MemberDevice");

export const MemberDevicesResponseSchema = z
  .object({ devices: z.array(MemberDeviceSchema) })
  .openapi("MemberDevicesResponse");

export const RegisterDeviceBodySchema = z
  .object({
    token: z.string().min(1).max(500),
    platform: z.enum(["ios", "android"]),
    environment: z.enum(["sandbox", "production"]).default("production"),
  })
  .openapi("RegisterDeviceBody");

export const RegisterDeviceResponseSchema = z
  .object({ id: z.string(), registered: z.boolean() })
  .openapi("RegisterDeviceResponse");

export const DeleteDeviceBodySchema = z.object({ token: z.string().min(1).max(500) }).openapi("DeleteDeviceBody");

export const DeleteDeviceResponseSchema = z.object({ unregistered: z.boolean() }).openapi("DeleteDeviceResponse");

export const CreatePhotoUploadUrlBodySchema = z
  .object({
    contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    kind: z.enum(["avatar", "original"]).optional(),
  })
  .openapi("CreatePhotoUploadUrlBody");

export const PhotoUploadUrlResponseSchema = z
  .object({ uploadUrl: z.string(), path: z.string(), token: z.string(), key: z.string() })
  .openapi("PhotoUploadUrlResponse");

export const SetPhotoBodySchema = z
  .union([
    z.object({ key: z.string().min(1), originalKey: z.string().min(1).nullable().optional() }),
    z.object({ key: z.string().min(1).optional(), originalKey: z.string().min(1) }),
  ])
  .openapi("SetPhotoBody", {
    description: "Provide an avatar key or a non-null original key. Original-only writes preserve the current avatar.",
  });

export const PhotoResponseSchema = z
  .object({ avatarUrl: z.string(), originalUrl: z.string().nullable() })
  .openapi("PhotoResponse");

export const DeletePhotoResponseSchema = z.object({ success: z.boolean() }).openapi("DeletePhotoResponse");

/** Directory mode has no contact or administrative fields, even for admins. */
export const DirectoryMemberSchema = z
  .object({
    id: z.string(),
    name: z.string().nullable(),
    playaName: z.string().nullable(),
    directoryNameDisplay: z.string().nullable(),
    profilePhotoPath: z.string().nullable(),
    homeCity: z.string().nullable(),
    role: z.string().nullable(),
    bio: z.string().nullable(),
    yearJoined: z.number().int().nullable(),
    is747Alumni: z.boolean(),
    showSocialsInDirectory: z.boolean(),
    socialMedia: z.record(z.string(), z.unknown()).nullable(),
    yearsAttended: z.array(z.number().int()),
    attendanceResponse: z.string().nullable(),
  })
  .openapi("DirectoryMember");
