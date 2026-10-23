import type { Member, PlayaOSClient } from "@playaos/api-client";

import { ActionError } from "@/lib/errors/errors";
import { createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";
import { INVITABLE_STATUSES, sanitizeInviteListEmail, sanitizeInviteListName } from "./invitation-format";

export interface UninvitedMember {
  id: string;
  name: string;
  email: string;
}

export interface InvitationsDomain {
  countUninvited(): Promise<number>;
  listUninvited(): Promise<UninvitedMember[]>;
}

function playaosInvitations(getClient: () => PlayaOSClient): InvitationsDomain {
  async function candidates() {
    const members: Member[] = [];
    let cursor: string | undefined;
    do {
      const page = await getClient().members.list({
        statuses: INVITABLE_STATUSES.join(","),
        sortBy: "name",
        sortOrder: "asc",
        limit: 100,
        cursor,
      });
      members.push(
        ...page.data.filter((member) => member.invitedAt === null && /^[^@]*@[^@]*$/.test(member.email ?? "")),
      );
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return members;
  }
  return {
    async countUninvited() {
      return (await candidates()).length;
    },
    async listUninvited() {
      return (await candidates()).flatMap((member) => {
        const email = sanitizeInviteListEmail(member.email);
        return email
          ? [
              {
                id: member.id,
                name: sanitizeInviteListName({
                  name: member.name,
                  first_name: member.firstName,
                  last_name: member.lastName,
                }),
                email,
              },
            ]
          : [];
      });
    },
  };
}

function legacyInvitations(): InvitationsDomain {
  return {
    async countUninvited() {
      const { count, error } = await createServiceClient()
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .is("invited_at", null)
        .in("status", INVITABLE_STATUSES)
        .not("email", "is", null)
        .neq("email", "")
        .like("email", "%@%")
        .not("email", "like", "%@%@%");
      if (error) throw new ActionError(error.message, "DATABASE");
      return count ?? 0;
    },
    async listUninvited() {
      const { data, error } = await createServiceClient()
        .from("profiles")
        .select("id, name, email, first_name, last_name")
        .is("invited_at", null)
        .in("status", INVITABLE_STATUSES)
        .not("email", "is", null)
        .neq("email", "")
        .like("email", "%@%")
        .not("email", "like", "%@%@%")
        .order("name");
      if (error) throw new ActionError(error.message, "DATABASE");
      return (data ?? []).flatMap((row) => {
        const email = sanitizeInviteListEmail(row.email);
        return email ? [{ id: row.id, name: sanitizeInviteListName(row), email }] : [];
      });
    },
  };
}

export function buildInvitationsDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("invitations"),
): InvitationsDomain {
  return backend === "playaos" ? playaosInvitations(getClient) : legacyInvitations();
}
