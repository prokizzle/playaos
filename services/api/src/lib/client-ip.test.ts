import { describe, expect, it } from "vitest";

import { clientIpBucketFromHeaders, clientIpFromHeaders, ipBucketKey } from "./client-ip";

function headers(values: Record<string, string>) {
  return (name: string) => values[name];
}

describe("clientIpFromHeaders", () => {
  it("reads x-real-ip first: Vercel overwrites it, so a client cannot spoof it", () => {
    expect(clientIpFromHeaders(headers({ "x-real-ip": "198.51.100.1", "x-forwarded-for": "192.0.2.9" }))).toBe(
      "198.51.100.1",
    );
  });

  it("falls back to the first x-forwarded-for entry", () => {
    expect(clientIpFromHeaders(headers({ "x-forwarded-for": " 192.0.2.9 , 10.0.0.1" }))).toBe("192.0.2.9");
  });

  it("ignores x-vercel-forwarded-for, which Vercel does not document as overwritten", () => {
    expect(
      clientIpFromHeaders(
        headers({
          "x-vercel-forwarded-for": "203.0.113.7",
          "x-real-ip": "198.51.100.1",
          "x-forwarded-for": "192.0.2.9",
        }),
      ),
    ).toBe("198.51.100.1");
    expect(clientIpFromHeaders(headers({ "x-vercel-forwarded-for": "203.0.113.7" }))).toBe("unknown");
  });

  it("skips empty values", () => {
    expect(clientIpFromHeaders(headers({ "x-real-ip": " ", "x-forwarded-for": "198.51.100.1" }))).toBe("198.51.100.1");
  });

  it("returns unknown when no header is present", () => {
    expect(clientIpFromHeaders(headers({}))).toBe("unknown");
  });
});

describe("ipBucketKey", () => {
  it("keeps an IPv4 address as is", () => {
    expect(ipBucketKey("203.0.113.7")).toBe("203.0.113.7");
  });

  it("reduces an IPv6 address to its /64 prefix", () => {
    expect(ipBucketKey("2001:db8:85a3:12:8a2e:370:7334:1")).toBe("2001:db8:85a3:12::/64");
    expect(ipBucketKey("2001:DB8:85A3:12:ffff:ffff:ffff:ffff")).toBe("2001:db8:85a3:12::/64");
  });

  it("puts every address of one /64 in the same bucket, and different /64s apart", () => {
    expect(ipBucketKey("2001:db8::1")).toBe(ipBucketKey("2001:db8:0:0:dead:beef:0:42"));
    expect(ipBucketKey("2001:db8:0:1::1")).not.toBe(ipBucketKey("2001:db8:0:2::1"));
  });

  it("handles compressed forms and zone ids", () => {
    expect(ipBucketKey("::1")).toBe("0:0:0:0::/64");
    expect(ipBucketKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
  });

  it("maps IPv4-mapped IPv6 back to the IPv4 address", () => {
    expect(ipBucketKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(ipBucketKey("::ffff:cb00:7107")).toBe("203.0.113.7");
  });

  it("returns non-IP values unchanged", () => {
    expect(ipBucketKey("unknown")).toBe("unknown");
    expect(ipBucketKey("not:an:ip")).toBe("not:an:ip");
  });
});

describe("clientIpBucketFromHeaders", () => {
  it("resolves the header and reduces it to the bucket key", () => {
    expect(clientIpBucketFromHeaders(headers({ "x-real-ip": "2001:db8:1:2:3:4:5:6" }))).toBe("2001:db8:1:2::/64");
  });
});
