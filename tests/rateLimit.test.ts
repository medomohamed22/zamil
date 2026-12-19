import { beforeEach, describe, expect, it } from "vitest";
import { clientIp, rateLimit, resetRateLimits } from "@/lib/server/rateLimit";

describe("rateLimit", () => {
  beforeEach(() => resetRateLimits());

  it("allows up to the limit, then blocks until the window resets", () => {
    const t0 = 1_000_000;
    expect(rateLimit("a", 2, 1000, t0).ok).toBe(true);
    expect(rateLimit("a", 2, 1000, t0).ok).toBe(true);
    const blocked = rateLimit("a", 2, 1000, t0 + 10);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfter).toBe(1);
    expect(rateLimit("a", 2, 1000, t0 + 1000).ok).toBe(true);
  });

  it("keeps keys independent", () => {
    rateLimit("a", 1, 1000, 0);
    expect(rateLimit("b", 1, 1000, 0).ok).toBe(true);
  });
});

describe("clientIp", () => {
  it("reads the first forwarded address", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" }))).toBe("1.2.3.4");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});

describe("rateLimit hardening", () => {
  beforeEach(() => resetRateLimits());
  it("charges by cost and does not count refused requests", () => {
    expect(rateLimit("c", 3, 1000, 0, 2).ok).toBe(true);
    expect(rateLimit("c", 3, 1000, 0, 2).ok).toBe(false);
    expect(rateLimit("c", 3, 1000, 0, 1).ok).toBe(true);
  });
  it("evicts the oldest buckets instead of resetting everyone", () => {
    rateLimit("oldest", 1, 60_000, 0);
    rateLimit("keep", 1, 60_000, 0);
    for (let i = 0; i < 9_998; i++) rateLimit(`flood-${i}`, 1, 60_000, 1); // store is now full
    rateLimit("one-more", 1, 60_000, 1); // evicts only "oldest"
    expect(rateLimit("keep", 1, 60_000, 2).ok).toBe(false);
    expect(rateLimit("oldest", 1, 60_000, 2).ok).toBe(true);
  });
  it("keys IPv6 clients by /64", () => {
    const a = clientIp(new Headers({ "x-forwarded-for": "2001:db8:1:2:aaaa::1" }));
    const b = clientIp(new Headers({ "x-forwarded-for": "2001:db8:1:2:bbbb::9" }));
    expect(a).toBe(b);
    expect(a).toBe("2001:db8:1:2::/64");
  });
});
