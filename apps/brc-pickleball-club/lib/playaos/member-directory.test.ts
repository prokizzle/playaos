import { createClient, type DirectoryMember } from "@playaos/api-client";
import { expect, it, vi } from "vitest";
import {
  directoryPhotoSource,
  directoryCardProps,
  readMemberDirectory,
  readMemberDirectoryProfile,
} from "./member-directory";

const member: DirectoryMember = {
  id: "profile",
  name: "Member A.",
  playaName: null,
  directoryNameDisplay: "first_last_initial",
  profilePhotoPath: null,
  homeCity: null,
  role: "member",
  bio: "Safe biography",
  yearJoined: 2024,
  is747Alumni: false,
  showSocialsInDirectory: false,
  socialMedia: null,
  yearsAttended: [2025],
  attendanceResponse: null,
};
function context() {
  const client = createClient({ apiKey: "test", baseUrl: "https://api.example.test/api/v1" }).withMember(
    "verified-token",
  );
  vi.spyOn(client.org, "get").mockResolvedValue({ id: "org" } as Awaited<ReturnType<typeof client.org.get>>);
  const directory = vi.spyOn(client.members, "directory");
  const privateRead = vi.spyOn(client.members, "get");
  const adminList = vi.spyOn(client.members, "list");
  return { ctx: { claims: { orgId: "org", profileId: "profile" }, client }, directory, privateRead, adminList };
}
it("uses bound safe directory pages without private/admin reads or opt-in filtering", async () => {
  const { ctx, directory, privateRead, adminList } = context();
  directory
    .mockResolvedValueOnce({ data: [member], nextCursor: "next", total: 2 })
    .mockResolvedValueOnce({ data: [{ ...member, id: "other" }], nextCursor: null, total: 2 });
  expect(await readMemberDirectory(ctx)).toHaveLength(2);
  expect(directory.mock.calls).toEqual([[{ cursor: undefined }], [{ cursor: "next" }]]);
  expect(privateRead).not.toHaveBeenCalled();
  expect(adminList).not.toHaveBeenCalled();
});
it("uses the safe id filter and never substitutes a different returned profile", async () => {
  const { ctx, directory } = context();
  directory.mockResolvedValue({ data: [member], nextCursor: null, total: 1 });
  expect(await readMemberDirectoryProfile(ctx, "profile")).toEqual(member);
  expect(directory).toHaveBeenCalledWith({ id: "profile" });
  expect(await readMemberDirectoryProfile(ctx, "unknown")).toBeNull();
});
it("fails closed on a cross-camp context before listing", async () => {
  const { ctx, directory } = context();
  await expect(readMemberDirectory({ ...ctx, claims: { ...ctx.claims, orgId: "foreign" } })).rejects.toThrow(
    "does not match",
  );
  expect(directory).not.toHaveBeenCalled();
});
it.each([403, 503])(
  "preserves denial/outage %s instead of inventing empty directory or missing profile",
  async (status) => {
    const { ctx, directory } = context();
    const failure = Object.assign(new Error("Upstream failure"), { status });
    directory.mockRejectedValue(failure);
    await expect(readMemberDirectory(ctx)).rejects.toBe(failure);
    await expect(readMemberDirectoryProfile(ctx, "profile")).rejects.toBe(failure);
  },
);
it("passes only explicit safe display fields and never treats social consent as profile visibility", () => {
  const card = directoryCardProps({
    ...member,
    profilePhotoPath: "//unsafe.example/pic",
    socialMedia: { instagram: "private" },
    email: "secret@example.test",
    phone: "secret",
  } as DirectoryMember);
  expect(card.name).toBe("Member A.");
  expect(card.profilePhotoPath).toBeNull();
  expect(card.socialMedia).toEqual({});
  expect(card.isAttendingThisYear).toBeNull();
  expect(card).not.toHaveProperty("email");
  expect(card).not.toHaveProperty("phone");
});

it.each([
  ["https://fixture.supabase.co/storage/v1/object/public/profile-photos/avatar.jpg", true],
  ["/member-avatar.png", true],
  ["https://external.example.test/avatar.jpg", false],
  ["https://fixture.supabase.co/storage/v1/object/sign/private/avatar.jpg", false],
  ["https://fixture.supabase.co.evil.test/storage/v1/object/public/avatar.jpg", false],
  ["https://user:pass@fixture.supabase.co/storage/v1/object/public/avatar.jpg", false],
  ["//fixture.supabase.co/storage/v1/object/public/avatar.jpg", false],
] as const)("keeps directory photo source %s compatible with the host optimizer", (source, allowed) => {
  expect(directoryPhotoSource(source, "https://fixture.supabase.co")).toBe(allowed ? source : null);
});
