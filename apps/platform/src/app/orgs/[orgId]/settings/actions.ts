"use server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  getOrgSettings,
  saveCustomDomain as saveCustomDomainData,
  saveSignInOptions as saveSignInOptionsData,
  updateOrgSettings,
} from "./data";

export interface GeneralInput {
  name: string;
  description: string | null;
  tagline: string | null;
}

export interface BrandingInput {
  logoUrl: string | null;
  heroUrl: string | null;
  authLogoUrl: string | null;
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

export type ActionResult = { success: true } | { success: false; error: string };

const hexColor = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Must be a hex color (e.g. #ff0000)")
  .nullable();
const httpUrl = z.string().url().nullable();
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

async function authorize(orgId: string): Promise<{ ok: true } | { ok: false; result: ActionResult }> {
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
  // Merge with a re-read so saving one section never blanks the others. authorize already
  // confirmed the org exists, so a null here is a transient read failure — fail rather than
  // overwrite the other sections with nulls.
  const current = await getOrgSettings(orgId);
  if (!current) return { success: false, error: "Could not load current settings. Please try again." };
  return toResult(
    updateOrgSettings(orgId, {
      name: name.data,
      description: input.description,
      tagline: input.tagline,
      logoUrl: current.logoUrl,
      heroUrl: current.heroUrl,
      authLogoUrl: current.authLogoUrl,
      authPrimaryColor: current.authPrimaryColor,
      authLegalCopy: current.authLegalCopy,
      authShowPoweredBy: current.authShowPoweredBy,
    }),
    orgId,
  );
}

export async function updateBranding(orgId: string, input: BrandingInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  const validated = z
    .object({
      logoUrl: httpUrl,
      heroUrl: httpUrl,
      authLogoUrl: httpUrl,
      authPrimaryColor: hexColor,
      authLegalCopy: legalCopy,
      authShowPoweredBy: z.boolean(),
    })
    .safeParse({
      logoUrl: input.logoUrl,
      heroUrl: input.heroUrl,
      authLogoUrl: input.authLogoUrl,
      authPrimaryColor: input.authPrimaryColor,
      authLegalCopy: input.authLegalCopy,
      authShowPoweredBy: input.authShowPoweredBy,
    });
  if (!validated.success) return { success: false, error: firstIssue(validated.error) };
  const current = await getOrgSettings(orgId);
  if (!current) return { success: false, error: "Could not load current settings. Please try again." };
  return toResult(
    updateOrgSettings(orgId, {
      name: current.name,
      description: current.description,
      tagline: current.tagline,
      logoUrl: input.logoUrl,
      heroUrl: input.heroUrl,
      authLogoUrl: input.authLogoUrl,
      authPrimaryColor: input.authPrimaryColor,
      authLegalCopy: input.authLegalCopy,
      authShowPoweredBy: input.authShowPoweredBy,
    }),
    orgId,
  );
}

export async function saveCustomDomain(orgId: string, input: CustomDomainInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  // Empty string clears the domain back to null (the DB column is nullable).
  const parsed = z
    .object({ customDomain: z.union([z.literal(""), hostname]), authCustomDomain: hostname.nullable() })
    .safeParse(input);
  if (!parsed.success) return { success: false, error: firstIssue(parsed.error) };
  return toResult(saveCustomDomainData(orgId, parsed.data.customDomain || null, parsed.data.authCustomDomain), orgId);
}

export async function saveSignInOptions(orgId: string, input: SignInInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  return toResult(saveSignInOptionsData(orgId, input), orgId);
}
