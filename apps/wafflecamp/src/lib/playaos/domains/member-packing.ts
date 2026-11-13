import type { PackingItem, PackingItemStatus, PlayaOSClient } from "@playaos/api-client";

import type { PackingStatus } from "@/lib/contracts/packing-list";
import { ValidationError } from "@/lib/errors/errors";

/**
 * The acting member's own packing list on PlayaOS v1 `/packing*` (ADR-103 D6
 * swap; ADR-071 on the PlayaOS side). Playaos-only: callers keep their legacy
 * branch and pick this one when `globalBackend() === "playaos"`.
 *
 * PlayaOS identifies items by slug (`shelter/rebar-caps`, `camp:<uuid>`, or
 * `me:<uuid>` for the member's own items), and slugs contain `/`. Items leave
 * here with an opaque base64url id so they survive a URL path segment
 * (`/api/member/packing/:id`); categories are identified by name.
 */

export interface MemberPackingCategory {
  id: string;
  name: string;
  sort_order: number;
}

/** Same shape as the legacy page's rows. PlayaOS has no per-item priority. */
export interface MemberPackingItem {
  id: string;
  category_id: string;
  name: string;
  priority: string | null;
  notes: string | null;
  sort_order: number;
  status: string;
  memberNotes: string | null;
  isCustom: boolean;
}

export interface MemberPackingList {
  categories: MemberPackingCategory[];
  items: MemberPackingItem[];
  year: number;
}

/**
 * The event a packing call is scoped to (ADR-132), sent as given. None keeps the server's active-year
 * default. `year` is the selection's own year, which an undated event with no camp-year mapping
 * needs (#2509 review, r4560677994 / r4560678023); it is only ever sent alongside `eventId`.
 */
export interface MemberPackingScope {
  eventId?: string;
  year?: number;
}

export interface MemberPackingDomain {
  getList(scope?: MemberPackingScope): Promise<MemberPackingList>;
  /**
   * `review` is the legacy "no status yet" and cannot be set on PlayaOS. With `eventId`, PlayaOS
   * validates the event (a member's draft 404, an archived event 403 EVENT_READ_ONLY).
   */
  setStatus(itemId: string, status: PackingStatus, year?: number, scope?: MemberPackingScope): Promise<void>;
  addPersonalItem(input: { name: string; category: string; notes: string | null }): Promise<{ id: string }>;
  /** Only the member's own (`me:`) items can be removed. */
  removePersonalItem(itemId: string): Promise<void>;
}

const PERSONAL_SLUG_PREFIX = "me:";
/** PlayaOS reports "no status" as null; the legacy UI calls that state `review`. */
const NO_STATUS = "review";

export function encodePackingItemId(slug: string): string {
  return Buffer.from(slug, "utf8").toString("base64url");
}

export function decodePackingItemId(id: string): string {
  const slug = /^[A-Za-z0-9_-]+$/.test(id) ? Buffer.from(id, "base64url").toString("utf8") : "";
  if (!slug || encodePackingItemId(slug) !== id) {
    throw new ValidationError("Invalid packing item id");
  }
  return slug;
}

function toItem(item: PackingItem): MemberPackingItem {
  return {
    id: encodePackingItemId(item.slug),
    category_id: item.category,
    name: item.name,
    priority: null,
    notes: item.notes,
    sort_order: item.sortOrder,
    status: item.status ?? NO_STATUS,
    memberNotes: item.memberNotes,
    isCustom: item.layer === "personal",
  };
}

function toCategories(items: PackingItem[]): MemberPackingCategory[] {
  const order = new Map<string, number>();
  for (const item of items) {
    if (!order.has(item.category)) order.set(item.category, order.size);
  }
  return [...order].map(([name, index]) => ({ id: name, name, sort_order: index }));
}

export function buildMemberPackingDomain(getClient: () => PlayaOSClient): MemberPackingDomain {
  return {
    async getList(scope) {
      const { items, year } = await getClient().packing.list(scope?.eventId === undefined ? undefined : scope);
      return { categories: toCategories(items), items: items.map(toItem), year };
    },
    async setStatus(itemId, status, year, scope) {
      if (status === NO_STATUS) {
        throw new ValidationError("PlayaOS has no “Review” status. Choose another status.");
      }
      await getClient().packing.setStatus({
        slug: decodePackingItemId(itemId),
        status: status as PackingItemStatus,
        ...(year === undefined ? {} : { year }),
        // The scope as given: its own year, when it has one, is the pair the page rendered.
        ...(scope?.eventId === undefined ? {} : scope),
      });
    },
    async addPersonalItem({ name, category, notes }) {
      const { id } = await getClient().packing.personalItems.create({ name, category, notes });
      return { id: encodePackingItemId(`${PERSONAL_SLUG_PREFIX}${id}`) };
    },
    async removePersonalItem(itemId) {
      const slug = decodePackingItemId(itemId);
      if (!slug.startsWith(PERSONAL_SLUG_PREFIX)) {
        throw new ValidationError("Only your own packing items can be deleted");
      }
      await getClient().packing.personalItems.remove(slug.slice(PERSONAL_SLUG_PREFIX.length));
    },
  };
}
