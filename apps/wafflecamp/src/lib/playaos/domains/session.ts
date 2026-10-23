import { ApiClientError, type Member, type PlayaOSClient } from "@playaos/api-client";

import { createClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

/**
 * Normalized current-member shape, identical across both backends so call
 * sites do not branch on the flag.
 */
export interface CurrentMember {
  id: string;
  email: string;
  name: string | null;
  role: string | null;
  adminRoles: string[];
  isDeveloper: boolean;
  profilePhotoPath: string | null;
}

export interface SessionDomain {
  /** The acting member for the request, or null when unauthenticated. */
  getCurrentMember(): Promise<CurrentMember | null>;
}

function toCurrentMember(member: Member): CurrentMember {
  return {
    id: member.id,
    email: member.email,
    name: member.name,
    role: member.role,
    adminRoles: member.adminRoles ?? [],
    isDeveloper: member.isDeveloper ?? false,
    profilePhotoPath: member.profilePhotoPath ?? null,
  };
}

/** PlayaOS over REST: `GET /members/me`, authorized by the bound member token. */
function playaosSession(getClient: () => PlayaOSClient): SessionDomain {
  return {
    async getCurrentMember() {
      try {
        return toCurrentMember(await getClient().members.get("me"));
      } catch (error) {
        // A rejected/expired member token is an unauthenticated request, not a
        // facade failure — mirror the legacy null return.
        if (error instanceof ApiClientError && error.status === 401) return null;
        throw error;
      }
    },
  };
}

/** Legacy: the existing Supabase profile read, moved behind the operation.
 *
 * Resolves the session from the **request cookies** (server components /
 * server actions). The caller (`getMemberToken`) has already validated the
 * user with `getUser()`, so this reads the id from the session rather than
 * re-validating — one auth round trip per render, not two.
 *
 * The member token passed to `getPlayaos()` is consumed only by the `playaos`
 * half, so a bearer-only API route must run with `PLAYAOS_BACKEND=playaos` (or
 * `PLAYAOS_BACKEND__SESSION=playaos` locally) — a limitation until Phase 5
 * flips the global flag.
 */
function legacySession(): SessionDomain {
  return {
    async getCurrentMember() {
      const supabase = await createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const userId = session?.user.id;
      if (!userId) return null;

      const { data } = await supabase
        .from("profiles")
        .select("id, email, name, role, admin_roles, is_developer, profile_photo_path")
        .eq("id", userId)
        .single();
      if (!data) return null;

      return {
        id: data.id,
        email: data.email,
        name: data.name,
        role: data.role,
        adminRoles: Array.isArray(data.admin_roles) ? data.admin_roles : [],
        isDeveloper: data.is_developer === true,
        profilePhotoPath: data.profile_photo_path ?? null,
      };
    },
  };
}

export function buildSessionDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("session"),
): SessionDomain {
  return backend === "playaos" ? playaosSession(getClient) : legacySession();
}
