import { api } from '@/lib/api';
import { runEventScoped, withEventId } from '@/lib/event-scope';
import type { DirectoryFilters } from '@/lib/queries/profiles';
import type { DirectoryMember } from '@/types/directory';
import type { SocialMedia } from '@/types/member';

interface ApiDirectoryMember {
  id: string;
  name?: string | null;
  playaName?: string | null;
  homeCity?: string | null;
  profilePhotoUrl?: string | null;
  directoryNameDisplay?: string | null;
  bio?: string | null;
  yearJoined?: number | null;
  yearsAttended?: number[];
  role?: string | null;
  is747Alumni?: boolean | null;
  isAttendingThisYear?: boolean | null;
  showSocialsInDirectory?: boolean;
  socialMedia?: SocialMedia | null;
}
interface ApiDirectoryResponse {
  members: ApiDirectoryMember[];
  total: number;
  limit: number;
  offset: number;
}

function fromApi(member: ApiDirectoryMember): DirectoryMember {
  // Explicit directory allowlist: do not retain unexpected private profile fields.
  return {
    id: member.id,
    name: member.name ?? undefined,
    playaName: member.playaName ?? undefined,
    homeCity: member.homeCity ?? undefined,
    profilePhotoUrl: member.profilePhotoUrl ?? undefined,
    directoryNameDisplay: member.directoryNameDisplay ?? undefined,
    bio: member.bio ?? undefined,
    yearJoined: member.yearJoined ?? undefined,
    yearsAttended: member.yearsAttended ?? [],
    role: member.role ?? undefined,
    is747Alumni: member.is747Alumni ?? undefined,
    isAttendingThisYear: member.isAttendingThisYear ?? undefined,
    showSocialsInDirectory: member.showSocialsInDirectory === true,
    socialMedia:
      member.showSocialsInDirectory === true ? (member.socialMedia ?? undefined) : undefined,
  };
}

/** GET /api/member/directory for `eventId` (null: the server's single event). */
function getDirectoryPage(params: URLSearchParams, eventId: string | null) {
  return runEventScoped(
    (request) =>
      api.get<ApiDirectoryResponse>(
        withEventId(`/api/member/directory?${params}`, request.eventId),
        request.options,
      ),
    { kind: 'pinned', eventId },
  );
}

export async function fetchDirectory(
  search: string,
  offset: number,
  filters: DirectoryFilters,
  eventId: string | null,
) {
  const params = new URLSearchParams({ q: search, limit: '50', offset: String(offset) });
  if (filters.comingThisYear !== undefined)
    params.set('comingThisYear', String(filters.comingThisYear));
  // Existing Crew passes a legacy LIKE wrapper. The API owns literal substring matching.
  if (filters.homeCity) params.set('homeCity', filters.homeCity.replace(/^%|%$/g, ''));
  if (filters.shelterId) params.set('shelterId', filters.shelterId);
  if (filters.shiftId) params.set('shiftTypeId', filters.shiftId);
  const response = await getDirectoryPage(params, eventId);
  const next = response.offset + response.members.length;
  const hasMore = response.members.length > 0 && next < response.total;
  return {
    members: response.members.map(fromApi),
    hasMore,
    nextOffset: hasMore ? next : undefined,
  };
}

export async function fetchDirectoryMember(
  id: string,
  eventId: string | null,
): Promise<DirectoryMember> {
  const params = new URLSearchParams({ id, limit: '1', offset: '0' });
  const response = await getDirectoryPage(params, eventId);
  const member = response.members.find((row) => row.id.toLowerCase() === id.toLowerCase());
  if (!member) throw new Error('Member not found');
  return fromApi(member);
}
