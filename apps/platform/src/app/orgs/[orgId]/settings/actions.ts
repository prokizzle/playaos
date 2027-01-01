"use server";

import { revalidatePath } from "next/cache";

import { deleteFile, extractStorageKey, getPublicUrl, uploadFile } from "@playa-os/portal-infra/storage";
import { isReservedOrgName, RESERVED_ORG_NAME_MESSAGE } from "@playa-os/shared";
import { z } from "zod";

import { invalidate } from "@/lib/cache/invalidate";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  getCustomDomainState,
  getOrgSettings,
  type OrgCustomDomainState,
  refreshCustomDomainVerification,
  saveCustomDomain as saveCustomDomainData,
  saveSignInOptions as saveSignInOptionsData,
  type UpdateOrgSettingsFields,
  updateOrgSettings,
} from "./data";

const BRANDING_BUCKET = "branding";
const IMAGE_KINDS = {
  logo: "logoUrl",
  hero: "heroUrl",
  authLogo: "authLogoUrl",
} as const satisfies Record<string, keyof UpdateOrgSettingsFields>;
export type BrandingImageKind = keyof typeof IMAGE_KINDS;
// `kind` is only a TS union; at runtime a server action accepts any string. It is interpolated into the
// storage key, so it must be an own key of IMAGE_KINDS (no `../`, `#`, or prototype keys).
const brandingImageKind = z.enum(Object.keys(IMAGE_KINDS) as [BrandingImageKind, ...BrandingImageKind[]]);
const INVALID_KIND_RESULT = { success: false, error: "Unknown branding image type." } as const;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
// SVG is intentionally excluded: it can carry embedded scripts and the branding
// bucket is public same-origin, making SVG uploads a stored-XSS vector.
const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

export interface GeneralInput {
  name: string;
  description: string | null;
  tagline: string | null;
  contactEmail: string | null;
  emailFromName?: string;
}

export interface BrandingInput {
  authPrimaryColor: string | null;
  authLegalCopy: string | null;
  authShowPoweredBy: boolean;
}

export interface CustomDomainInput {
  customDomain: string;
  authCustomDomain: string | null;
}

export interface SignInInput {
  googleEnabled: boolean;
  appleEnabled: boolean;
  passkeysEnabled: boolean;
}

export type ActionResult =
  | { success: true; warning?: string; data?: OrgCustomDomainState }
  | { success: false; error: string };
export type UploadResult = { success: true; data: { url: string } } | { success: false; error: string };

const hexColor = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Must be a hex color (e.g. #ff0000)")
  .nullable();
const legalCopy = z.string().max(2000).nullable();
const hostname = z
  .string()
  .trim()
  .regex(
    /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/,
    "Must be a valid domain (e.g. camp.example.com)",
  );

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input";
}

async function authorize(
  orgId: string,
): Promise<{ ok: true } | { ok: false; result: { success: false; error: string } }> {
  const user = await requirePlatformUser();
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) return { ok: false, result: { success: false, error: "You don't have access to this organization." } };
  return { ok: true };
}

function toResult(promise: Promise<unknown>, orgId: string): Promise<ActionResult> {
  return Promise.resolve(promise).then(
    () => {
      revalidatePath(`/orgs/${orgId}/settings`);
      return { success: true } as const;
    },
    (error) => ({ success: false, error: error instanceof Error ? error.message : "Request failed" }) as const,
  );
}

export async function updateGeneral(orgId: string, input: GeneralInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  const name = z.string().min(2).max(80).safeParse(input.name);
  if (!name.success) return { success: false, error: firstIssue(name.error) };
  if (isReservedOrgName(name.data)) return { success: false, error: RESERVED_ORG_NAME_MESSAGE };
  // Empty string clears the contact email back to null (the DB column is nullable).
  const emailParsed = z.union([z.literal(""), z.email()]).safeParse(input.contactEmail ?? "");
  if (!emailParsed.success) return { success: false, error: "Contact email must be a valid email address." };
  const contactEmail = emailParsed.data === "" ? null : emailParsed.data;
  const emailFromName = z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^\r\n]*$/, "Email sender name cannot contain line breaks.")
    .safeParse(input.emailFromName ?? "PlayaOS");
  if (!emailFromName.success) return { success: false, error: firstIssue(emailFromName.error) };
  // Partial update: only the identity fields this section owns. updateOrgSettings leaves
  // image/color columns untouched, so a concurrent branding upload can't be clobbered.
  return toResult(
    updateOrgSettings(orgId, {
      name: name.data,
      description: input.description,
      tagline: input.tagline,
      contactEmail,
      emailFromName: emailFromName.data,
    }),
    orgId,
  );
}

export async function updateBranding(orgId: string, input: BrandingInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  const validated = z
    .object({
      authPrimaryColor: hexColor,
      authLegalCopy: legalCopy,
      authShowPoweredBy: z.boolean(),
    })
    .safeParse({
      authPrimaryColor: input.authPrimaryColor,
      authLegalCopy: input.authLegalCopy,
      authShowPoweredBy: input.authShowPoweredBy,
    });
  if (!validated.success) return { success: false, error: firstIssue(validated.error) };
  // Image URLs are managed by uploadBrandingImage/removeBrandingImage; partial
  // update leaves logo/hero/auth-logo columns untouched here.
  return toResult(
    updateOrgSettings(orgId, {
      authPrimaryColor: input.authPrimaryColor,
      authLegalCopy: input.authLegalCopy,
      authShowPoweredBy: input.authShowPoweredBy,
    }),
    orgId,
  );
}

/** Upload a branding image to the public `branding` bucket and store its URL. */
export async function uploadBrandingImage(
  orgId: string,
  kind: BrandingImageKind,
  formData: FormData,
): Promise<UploadResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  if (!brandingImageKind.safeParse(kind).success) return INVALID_KIND_RESULT;

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "Please choose a file to upload." };
  }
  if (!file.type.startsWith("image/")) {
    return { success: false, error: "Only image files are allowed." };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return { success: false, error: "Image must be 5MB or smaller." };
  }
  const ext = IMAGE_EXTENSIONS[file.type];
  if (!ext) {
    return { success: false, error: "Unsupported image type. Use PNG, JPEG, WEBP, or GIF." };
  }

  const path = `${orgId}/${kind}-${Date.now()}-${crypto.randomUUID()}.${ext}`;
  let uploaded = false;
  try {
    // Capture the prior object so we can clean it up after the column write succeeds.
    const previous = await getOrgSettings(orgId);
    const previousUrl = previous?.[IMAGE_KINDS[kind]] ?? null;

    await uploadFile(BRANDING_BUCKET, path, file, file.type);
    uploaded = true;
    const url = getPublicUrl(BRANDING_BUCKET, path);
    await updateOrgSettings(orgId, { [IMAGE_KINDS[kind]]: url });

    if (previousUrl && previousUrl !== url) await bestEffortDeleteBrandingObject(orgId, previousUrl);

    revalidatePath(`/orgs/${orgId}/settings`);
    return { success: true, data: { url } };
  } catch (error) {
    // The upload landed but a later step failed — delete the orphaned new object (best-effort).
    if (uploaded) {
      await deleteFile(BRANDING_BUCKET, path).catch((cleanupError) => {
        // biome-ignore lint/suspicious/noConsole: tagged server-side orphan-cleanup observability (Vercel runtime logs).
        console.error("[platform][branding-orphan-cleanup]", {
          bucket: BRANDING_BUCKET,
          key: path,
          error: cleanupError,
        });
      });
    }
    return { success: false, error: error instanceof Error ? error.message : "Upload failed" };
  }
}

/**
 * Best-effort removal of a stored branding object. Never throws — orphan cleanup must not fail the action.
 * Refuses to delete keys outside the caller org's namespace: the column was previously a free-form URL
 * input, so a crafted/legacy value pointing at another org's object must not cause a cross-tenant delete.
 */
async function bestEffortDeleteBrandingObject(orgId: string, url: string): Promise<void> {
  const key = extractStorageKey(url, BRANDING_BUCKET);
  if (!key) return;
  if (!key.startsWith(`${orgId}/`)) return;
  // Orphan cleanup is best-effort; a missing object must not fail the action.
  await deleteFile(BRANDING_BUCKET, key).catch((error) => {
    // biome-ignore lint/suspicious/noConsole: tagged server-side orphan-cleanup observability (Vercel runtime logs).
    console.error("[platform][branding-orphan-cleanup]", { bucket: BRANDING_BUCKET, key, error });
  });
}

/** Clear a branding image URL and best-effort delete the stored object. */
export async function removeBrandingImage(orgId: string, kind: BrandingImageKind): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  if (!brandingImageKind.safeParse(kind).success) return INVALID_KIND_RESULT;
  // Read the current URL first so we can clean up the stored object after clearing the
  // column. A failed read is surfaced as an error rather than silently clearing the column
  // without orphan cleanup (which would leak the stored file).
  let currentUrl: string | null;
  try {
    const current = await getOrgSettings(orgId);
    currentUrl = current?.[IMAGE_KINDS[kind]] ?? null;
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Failed to load current image." };
  }
  const result = await toResult(updateOrgSettings(orgId, { [IMAGE_KINDS[kind]]: null }), orgId);
  if (result.success && currentUrl) await bestEffortDeleteBrandingObject(orgId, currentUrl);
  return result;
}

export async function saveCustomDomain(orgId: string, input: CustomDomainInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  // Empty string clears the domain back to null (the DB column is nullable).
  const parsed = z
    .object({ customDomain: z.union([z.literal(""), hostname]), authCustomDomain: hostname.nullable() })
    .safeParse(input);
  if (!parsed.success) return { success: false, error: firstIssue(parsed.error) };
  try {
    const result = await saveCustomDomainData(orgId, parsed.data.customDomain || null, parsed.data.authCustomDomain);
    invalidate.orgSettings(orgId);
    return { success: true, warning: result.warning, data: result.state };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Request failed" };
  }
}

export async function refreshCustomDomain(orgId: string): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  try {
    const state = await refreshCustomDomainVerification(orgId);
    invalidate.orgSettings(orgId);
    return { success: true, data: state };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Request failed" };
  }
}

export async function loadCustomDomainState(orgId: string): Promise<OrgCustomDomainState | null> {
  const gate = await authorize(orgId);
  if (!gate.ok) return null;
  return getCustomDomainState(orgId);
}

export async function saveSignInOptions(orgId: string, input: SignInInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  return toResult(saveSignInOptionsData(orgId, input), orgId);
}
