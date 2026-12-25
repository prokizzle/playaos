import { isIPv4, isIPv6 } from "node:net";

/**
 * Resolve the caller's IP address for per-IP abuse limits.
 *
 * On Vercel, `x-forwarded-for` is overwritten by the platform and external IPs
 * are not forwarded, to prevent spoofing, and `x-real-ip` carries the same
 * value (https://vercel.com/docs/headers/request-headers). Those two are the
 * only headers Vercel documents as platform-set, so they are the only ones
 * read. `x-vercel-forwarded-for` is deliberately ignored: the docs say only
 * that it is "identical to x-forwarded-for", not that a client-sent value is
 * stripped, and if one survived, a random value per request would put every
 * request in its own bucket and bypass every per-IP limit.
 *
 * Off Vercel (local dev, tests) the headers are client-controlled, so a value
 * from here is only trustworthy in a Vercel deployment. Only the first entry of
 * a comma-separated list is used. Returns "unknown" when no header is present,
 * which makes every such request share one bucket.
 */
const CLIENT_IP_HEADERS = ["x-real-ip", "x-forwarded-for"] as const;

export function clientIpFromHeaders(get: (name: string) => string | null | undefined): string {
  for (const name of CLIENT_IP_HEADERS) {
    const ip = get(name)?.split(",")[0]?.trim();
    if (ip) return ip;
  }
  return "unknown";
}

/**
 * The bucket key for a per-IP limit: an IPv4 address as is, an IPv6 address as
 * its /64 prefix, and an IPv4-mapped IPv6 address (`::ffff:a.b.c.d`) as the
 * IPv4 address. A single VPS or home connection is routed a whole IPv6 /64, so
 * keying on the full address would hand an attacker 2^64 buckets and let them
 * evict throttled entries from the bounded maps. Anything that is not an IP
 * (for example "unknown") is returned unchanged.
 */
export function ipBucketKey(ip: string): string {
  if (isIPv4(ip)) return ip;
  if (!isIPv6(ip)) return ip;

  const groups = expandIPv6(ip.split("%")[0] ?? ip);
  if (!groups) return ip;
  const isV4Mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  if (isV4Mapped) {
    const [hi = 0, lo = 0] = groups.slice(6);
    return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join(".");
  }
  return `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}

/** Client IP from the headers, already reduced to its bucket key. */
export function clientIpBucketFromHeaders(get: (name: string) => string | null | undefined): string {
  return ipBucketKey(clientIpFromHeaders(get));
}

/** Eight 16-bit groups of a valid IPv6 address (which may end in dotted IPv4). */
function expandIPv6(ip: string): number[] | null {
  let text = ip.toLowerCase();
  const dotted = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted?.[1]) {
    const [a = 0, b = 0, c = 0, d = 0] = dotted[1].split(".").map(Number);
    text = `${text.slice(0, -dotted[1].length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head = "", tail] = text.split("::");
  const parse = (part: string) => (part === "" ? [] : part.split(":").map((g) => Number.parseInt(g, 16)));
  const headGroups = parse(head);
  const tailGroups = tail === undefined ? [] : parse(tail);
  const missing = 8 - headGroups.length - tailGroups.length;
  if (missing < 0 || (tail === undefined && missing !== 0)) return null;
  const groups = [...headGroups, ...new Array<number>(missing).fill(0), ...tailGroups];
  return groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}
