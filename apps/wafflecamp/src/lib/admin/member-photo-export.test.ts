import { describe, expect, it } from "vitest";

import {
  buildMemberPhotoManifest,
  getMemberPhotoSearchFilter,
  getPhotoExportFilename,
  getPhotoStoragePath,
  type MemberPhotoRow,
  sanitizePhotoFilenamePart,
} from "./member-photo-export";

const baseMember: MemberPhotoRow = {
  id: "12345678-aaaa-bbbb-cccc-123456789abc",
  name: "Ada Lovelace",
  firstName: "Ada",
  lastName: "Lovelace",
  email: "ada@example.com",
  role: "member",
  status: "active",
  attendanceResponse: "attending",
  profilePhotoPath: "avatars/ada.png",
  profilePhotoOriginalPath: null,
  storagePath: "avatars/ada.png",
  exportStoragePath: "avatars/ada.png",
};

describe("member photo export helpers", () => {
  it("extracts storage paths from public photo URLs and raw paths", () => {
    expect(getPhotoStoragePath("https://example.supabase.co/storage/v1/object/public/photos/avatars/ada.png")).toBe(
      "avatars/ada.png",
    );
    expect(getPhotoStoragePath("/avatars/ada.png")).toBe("avatars/ada.png");
    expect(getPhotoStoragePath("/photos/avatars/ada.png")).toBe("avatars/ada.png");
    expect(getPhotoStoragePath("photos/avatars/ada%20lovelace.png")).toBe("avatars/ada lovelace.png");
    expect(getPhotoStoragePath("photos/../../../etc/passwd")).toBeNull();
    expect(getPhotoStoragePath("https://example.com/not-a-photo.png")).toBeNull();
    expect(getPhotoStoragePath(null)).toBeNull();
  });

  it("sanitizes filename parts and preserves safe file extensions", () => {
    expect(sanitizePhotoFilenamePart("Ada Lovelace!")).toBe("ada-lovelace");
    expect(getPhotoExportFilename(baseMember)).toBe("ada-lovelace-12345678.png");
    expect(
      getPhotoExportFilename({
        ...baseMember,
        name: null,
        storagePath: "avatars/ada",
        exportStoragePath: "avatars/ada",
      }),
    ).toBe("ada-example-com-12345678.jpg");
  });

  it("prefers the original photo extension over the cropped avatar when exporting", () => {
    expect(
      getPhotoExportFilename({
        ...baseMember,
        storagePath: "avatars/ada.jpg",
        exportStoragePath: "avatars/ada/original.png",
      }),
    ).toBe("ada-lovelace-12345678.png");
  });

  it("includes missing and failed photo rows in the CSV manifest", () => {
    const manifest = buildMemberPhotoManifest([
      baseMember,
      { ...baseMember, id: "missing-1", storagePath: null, exportStoragePath: null },
      { ...baseMember, id: "failed-1", photoExportError: "photo download failed" },
    ]);

    expect(manifest).toContain(
      "member_id,name,email,role,status,attendance_response,photo_filename,missing_photo_reason",
    );
    expect(manifest).toContain("12345678-aaaa-bbbb-cccc-123456789abc,Ada Lovelace");
    expect(manifest).toContain("ada-lovelace-12345678.png");
    expect(manifest).toContain(
      "missing-1,Ada Lovelace,ada@example.com,member,active,attending,,missing uploaded profile photo",
    );
    expect(manifest).toContain("failed-1,Ada Lovelace,ada@example.com,member,active,attending,,photo download failed");
  });

  it("escapes spreadsheet formulas in the CSV manifest", () => {
    const manifest = buildMemberPhotoManifest([
      { ...baseMember, name: '=HYPERLINK("https://example.com")', email: "+person@example.com" },
    ]);

    expect(manifest).toContain('"\'=HYPERLINK(""https://example.com"")",\'+person@example.com');
  });

  it("quotes PostgREST search values that contain reserved separators", () => {
    expect(getMemberPhotoSearchFilter('Smith, John "Johnny"')).toBe(
      'name.ilike."%Smith, John \\"Johnny\\"%",email.ilike."%Smith, John \\"Johnny\\"%"',
    );
  });
});
