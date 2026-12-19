/** IP address classification (IPv4 and every IPv6 form). */

import { isIP } from "node:net";

function ipv4Private(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/** Expand an IPv6 address (any textual form, incl. embedded dotted IPv4) to 8 hextets. */
export function ipv6Hextets(ip: string): number[] | null {
  let addr = ip.toLowerCase().split("%")[0];
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
  if (dotted) {
    const p = dotted[1].split(".").map(Number);
    if (p.some((n) => n > 255)) return null;
    addr = `${addr.slice(0, -dotted[1].length)}${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part ? part.split(":").map((h) => parseInt(h, 16)) : []);
  const head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : fill < 0) return null;
  const out = [...head, ...Array(Math.max(0, fill)).fill(0), ...tail];
  return out.length === 8 && out.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffff) ? out : null;
}

function v4From(hi: number, lo: number): string {
  return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
}

/**
 * True for any address that is not plainly public. IPv6 is allowed only in
 * global unicast (2000::/3), and every form that embeds an IPv4 address
 * (mapped, compatible, NAT64, 6to4) is checked as that IPv4 address.
 */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return ipv4Private(ip);
  const h = ipv6Hextets(ip);
  if (!h) return true;
  const zeros = (n: number) => h.slice(0, n).every((x) => x === 0);
  // ::ffff:a.b.c.d (mapped) and ::a.b.c.d (compatible, incl. :: and ::1)
  if (zeros(5) && (h[5] === 0xffff || h[5] === 0)) return ipv4Private(v4From(h[6], h[7]));
  // 64:ff9b::/96 NAT64
  if (h[0] === 0x64 && h[1] === 0xff9b && h.slice(2, 6).every((x) => x === 0)) return ipv4Private(v4From(h[6], h[7]));
  // 2002::/16 6to4
  if (h[0] === 0x2002) return ipv4Private(v4From(h[1], h[2]));
  // Only global unicast 2000::/3 is public.
  return (h[0] & 0xe000) !== 0x2000;
}
