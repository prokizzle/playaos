import { getTableColumns, getTableName } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { listingFlags, listingImages, listingReplies, listings } from "./schema/schema";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const MIGRATION_RELATIVE = "supabase/migrations/20260627151621_marketplace_listings_schema.sql";

function resolveMigrationPath(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    const candidate = resolve(dir, MIGRATION_RELATIVE);
    if (existsSync(candidate)) {
      return candidate;
    }
    dir = dirname(dir);
  }
  throw new Error(`Could not locate ${MIGRATION_RELATIVE} from ${process.cwd()}`);
}

const sql = readFileSync(resolveMigrationPath(), "utf8");

describe("M4 marketplace schema — Drizzle defs", () => {
  it("exposes the four marketplace tables", () => {
    expect(getTableName(listings)).toBe("listings");
    expect(getTableName(listingImages)).toBe("listing_images");
    expect(getTableName(listingFlags)).toBe("listing_flags");
    expect(getTableName(listingReplies)).toBe("listing_replies");
  });

  it("models listings with the FTS column + key fields", () => {
    const cols = Object.keys(getTableColumns(listings));
    expect(cols).toEqual(
      expect.arrayContaining([
        "id",
        "userId",
        "category",
        "subcategory",
        "title",
        "body",
        "price",
        "location",
        "replyEmail",
        "status",
        "searchVector",
      ]),
    );
  });
});

describe("M4 marketplace schema — migration", () => {
  it("creates the four tables with RLS enabled", () => {
    for (const t of ["listings", "listing_images", "listing_flags", "listing_replies"]) {
      expect(sql).toMatch(new RegExp(`create table public\\.${t}`, "i"));
      expect(sql).toMatch(new RegExp(`alter table public\\.${t} enable row level security`, "i"));
    }
  });

  it("uses a generated tsvector FTS column with a GIN index", () => {
    expect(sql).toMatch(/search_vector\s+tsvector\s+generated always as/i);
    expect(sql).toMatch(/to_tsvector\('english'/i);
    expect(sql).toMatch(/create index idx_listings_search on public\.listings using gin \(search_vector\)/i);
  });

  it("scopes owner FKs to global_accounts and cascades", () => {
    expect(sql).toMatch(/user_id\s+uuid not null references public\.global_accounts \(id\) on delete cascade/i);
    expect(sql).toMatch(/from_user_id\s+uuid not null references public\.global_accounts \(id\) on delete cascade/i);
  });

  it("allows anonymous SELECT of active listings, owner SELECT of own, + owner-scoped writes", () => {
    expect(sql).toMatch(
      /create policy listings_select_active on public\.listings for select using \(status = 'active'\)/i,
    );
    expect(sql).toMatch(/create policy listings_select_own[\s\S]*user_id = public\.current_supabase_user_id\(\)/i);
    expect(sql).toMatch(/create policy listings_insert_own[\s\S]*current_supabase_user_id\(\)/i);
  });

  it("does not expose reply_email (PII) to anon/authenticated SELECT", () => {
    expect(sql).toMatch(/revoke select on public\.listings from anon, authenticated/i);
    const grant = sql.match(/grant select \(([\s\S]*?)\) on public\.listings to anon, authenticated/i);
    expect(grant).not.toBeNull();
    expect(grant?.[1]).not.toContain("reply_email");
    expect(grant?.[1]).toContain("title");
  });

  it("enforces category, status, title/body length, image position, and flag reason checks", () => {
    expect(sql).toMatch(/listings_category_check/i);
    expect(sql).toMatch(/listings_status_check/i);
    expect(sql).toMatch(/char_length\(title\) <= 100/i);
    expect(sql).toMatch(/char_length\(body\) <= 5000/i);
    expect(sql).toMatch(/position >= 1 and position <= 6/i);
    expect(sql).toMatch(/listing_images_listing_id_position_key unique \(listing_id, position\)/i);
    expect(sql).toMatch(/reason = any \(array\['spam','prohibited','other'\]/i);
  });
});
