"use server";

import { invalidate } from "@/lib/cache";
import { AuthError, ForbiddenError } from "@/lib/errors/errors";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

import { normalizeTagColor } from "./tag-colors";

type AdminMutationContext = { tags: Awaited<ReturnType<typeof requirePlayaosAdmin>>["tags"]; adminUserId: string };

async function requireAdminMutation(): Promise<AdminMutationContext | { error: string }> {
  try {
    const domains = await requirePlayaosAdmin();
    const member = await domains.session.getCurrentMember();
    if (!member) throw new AuthError();
    return { tags: domains.tags, adminUserId: member.id };
  } catch (e) {
    if (e instanceof AuthError) return { error: "Not authenticated" };
    if (e instanceof ForbiddenError) return { error: "Admin access required" };
    throw e;
  }
}

function isAuthContext(r: AdminMutationContext | { error: string }): r is AdminMutationContext {
  return !("error" in r);
}

export async function createTag(formData: FormData): Promise<{ error?: string }> {
  const ctx = await requireAdminMutation();
  if (!isAuthContext(ctx)) return { error: ctx.error };
  const { tags } = ctx;

  const name = formData.get("name") as string;
  const description = (formData.get("description") as string) || null;
  const color = normalizeTagColor(formData.get("color"));

  const { error } = await tags.create({ name, description, color });

  if (error) {
    return { error: error };
  }

  invalidate.adminMemberTags();
  return {};
}

export async function updateTag(tagId: string, formData: FormData): Promise<{ error?: string }> {
  const ctx = await requireAdminMutation();
  if (!isAuthContext(ctx)) return { error: ctx.error };
  const { tags } = ctx;

  const name = formData.get("name") as string;
  const description = (formData.get("description") as string) || null;
  const color = normalizeTagColor(formData.get("color"));

  const { error } = await tags.update(tagId, { name, description, color });

  if (error) return { error: error };

  invalidate.adminMemberTags();
  return {};
}

export async function deleteTag(tagId: string): Promise<{ error?: string }> {
  const ctx = await requireAdminMutation();
  if (!isAuthContext(ctx)) return { error: ctx.error };
  const { tags } = ctx;

  const { error } = await tags.delete(tagId);

  if (error) return { error: error };

  invalidate.adminMemberTags();
  return {};
}

export async function assignTag(userId: string, tagId: string): Promise<{ error?: string }> {
  const ctx = await requireAdminMutation();
  if (!isAuthContext(ctx)) return { error: ctx.error };
  const { tags, adminUserId } = ctx;

  const { error } = await tags.assign(userId, tagId, adminUserId);

  if (error) {
    return { error: error };
  }

  invalidate.adminMemberTags();
  return {};
}

export async function removeTag(userId: string, tagId: string): Promise<{ error?: string }> {
  const ctx = await requireAdminMutation();
  if (!isAuthContext(ctx)) return { error: ctx.error };
  const { tags } = ctx;

  const { error } = await tags.remove(userId, tagId);

  if (error) return { error: error };

  invalidate.adminMemberTags();
  return {};
}
