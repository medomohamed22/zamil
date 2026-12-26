import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { catalog, parseOkxTicker, piAmount, piAppForHost, sessionFromHeaders, signSession, tierLimits, verifySession } from "@/lib/server/pi";

describe("Pi session tokens", () => {
  beforeEach(() => {
    process.env.ZAMIL_SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
  });
  afterEach(() => {
    delete process.env.ZAMIL_SESSION_SECRET;
  });

  it("round-trips and rejects tampering and expiry", () => {
    const tok = signSession({ uid: "u1", username: "pioneer", net: "mainnet" });
    expect(verifySession(tok)?.uid).toBe("u1");
    const [h, body, sig] = tok.split(".");
    const forged = Buffer.from(JSON.stringify({ uid: "admin", username: "x", net: "mainnet", exp: 9e9 })).toString("base64url");
    expect(verifySession(`${h}.${forged}.${sig}`)).toBeNull();
    expect(verifySession(`${h}.${body}.AAAA`)).toBeNull();
    expect(verifySession(tok, Date.now() + 31 * 86400_000)).toBeNull();
    expect(verifySession("garbage")).toBeNull();
  });

  it("reads the Authorization header", () => {
    const tok = signSession({ uid: "u2", username: "p", net: "mainnet" });
    expect(sessionFromHeaders(new Headers({ Authorization: `Bearer ${tok}` }))?.uid).toBe("u2");
    expect(sessionFromHeaders(new Headers({ Authorization: "Bearer eyJhbGciOi.supabase.token" }))).toBeNull();
    expect(sessionFromHeaders(new Headers())).toBeNull();
  });

  it("refuses to sign without a strong secret", () => {
    process.env.ZAMIL_SESSION_SECRET = "short";
    expect(() => signSession({ uid: "u", username: "", net: "mainnet" })).toThrow();
    expect(verifySession("zs1.a.b")).toBeNull();
  });
});

describe("pricing", () => {
  it("parses OKX tickers and rejects bad ones", () => {
    expect(parseOkxTicker({ code: "0", data: [{ instId: "PI-USDT", last: "0.05159" }] })).toBe(0.05159);
    expect(parseOkxTicker({ code: "0", data: [{ instId: "BTC-USDT", last: "90000" }] })).toBeNull();
    expect(parseOkxTicker({ code: "51001", data: [] })).toBeNull();
    expect(parseOkxTicker({ code: "0", data: [{ instId: "PI-USDT", last: "0" }] })).toBeNull();
  });

  it("rounds Pi amounts up so the user never pays less than the price", () => {
    expect(piAmount(7.99, 0.05159)).toBe(154.88);
    expect(piAmount(0.99, 0.05159)).toBe(19.19);
    expect(piAmount(1, 0.5)).toBe(2);
  });

  it("has the planned catalog and limits (video only in Pro via credits)", () => {
    expect(catalog().map((c) => [c.id, c.usd, c.days])).toEqual([
      ["weekly", 1.49, 7],
      ["plus", 4.49, 30],
      ["pro", 9.99, 30],
      ["msgs50", 0.49, 30],
      ["msgs150", 0.99, 30],
      ["msgs400", 2.49, 30],
      ["images", 0.99, 30],
    ]);
    const l = tierLimits();
    expect(l.free).toEqual({ message: 10, image: 0, code: 0, smart: 0, app: 0, search: 0, deep: 0 });
    expect(l.pro.message).toBe(50);
    expect([l.free.deep, l.weekly.deep, l.plus.deep, l.pro.deep]).toEqual([0, 0, 0, 0]);
    expect([l.free.smart, l.weekly.smart, l.plus.smart, l.pro.smart]).toEqual([0, 0, 0, 0]);
  });
});

describe("per-host Pi app", () => {
  afterEach(() => {
    delete process.env.PI_TESTNET_HOST;
    delete process.env.PI_API_KEY;
    delete process.env.PI_API_KEY_TESTNET;
  });
  it("serves the Testnet app on its own host and Mainnet elsewhere", () => {
    process.env.PI_API_KEY = "main";
    process.env.PI_API_KEY_TESTNET = "test";
    process.env.PI_TESTNET_HOST = "zamil-testnet.vercel.app";
    expect(piAppForHost("zamil-testnet.vercel.app")).toMatchObject({ network: "testnet", apiKey: "test" });
    expect(piAppForHost("zamil-two.vercel.app")).toMatchObject({ network: "mainnet", apiKey: "main" });
    expect(piAppForHost(null).network).toBe("mainnet");
  });
});

describe("session revocation", () => {
  it("gives each sign-in its own id and refuses a signed-out token", async () => {
    process.env.ZAMIL_SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
    const { signSession, verifySession, authSession, revokeSession } = await import("@/lib/server/pi");
    const a = signSession({ uid: "u1", username: "x", net: "mainnet" });
    const b = signSession({ uid: "u1", username: "x", net: "mainnet" });
    const sa = verifySession(a)!;
    const sb = verifySession(b)!;
    expect(sa.sid).toBeTruthy();
    expect(sa.sid).not.toBe(sb.sid);
    const headers = (t: string) => new Headers({ authorization: `Bearer ${t}` });
    // Without a database the write fails, but this instance knows at once.
    await revokeSession(sa).catch(() => {});
    expect(await authSession(headers(a))).toBeNull();
    delete process.env.ZAMIL_SESSION_SECRET;
  });
});
