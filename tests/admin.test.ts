import { describe, expect, it } from "vitest";
import { dayCost, isAdmin, isAdminUsername } from "@/lib/admin";

describe("admin", () => {
  it("lets only the owner in", () => {
    expect(isAdminUsername("medomohamed22", "")).toBe(true);
    expect(isAdminUsername("MedoMohamed22", "")).toBe(true);
    expect(isAdminUsername("someone", "")).toBe(false);
    expect(isAdminUsername(undefined, "")).toBe(false);
    expect(isAdminUsername("a", "a, b")).toBe(true);
    expect(isAdminUsername("medomohamed22", "a,b")).toBe(false);
  });

  it("estimates Meta cost from tokens and media", () => {
    const c = dayCost({
      models: {
        "muse-ember-1.1": { runs: 1, prompt: 1_000_000, cached: 500_000, completion: 100_000 },
        "muse-spark-1.3": { runs: 1, prompt: 0, cached: 0, completion: 1_000_000 },
      },
      images: 2,
      searches: 4,
      videos: 1,
    });
    // ember: 0.5M*0.07 + 0.5M*0.002 + 0.1M*0.35 = 0.035 + 0.001 + 0.035; spark: 4.25
    expect(c.tokens).toBeCloseTo(4.321, 3);
    // 2 images 0.02 + 1 video 0.64 + 4 searches 0.01
    expect(c.media).toBeCloseTo(0.67, 3);
  });
});

describe("the owner", () => {
  const me = { uid: "uid-owner", username: "medomohamed22" };
  it("needs both the name and the uid", () => {
    expect(isAdmin(me, "uid-owner", "")).toBe(true);
    expect(isAdmin(me, " other , uid-owner ", "")).toBe(true);
    expect(isAdmin({ ...me, uid: "uid-in-another-app" }, "uid-owner", "")).toBe(false);
    expect(isAdmin({ ...me, username: "someone" }, "uid-owner", "")).toBe(false);
  });
  it("is nobody when the uid isn't set", () => {
    expect(isAdmin(me, "", "")).toBe(false);
    expect(isAdmin({ uid: "", username: me.username }, "", "")).toBe(false);
    expect(isAdmin(null, "uid-owner", "")).toBe(false);
  });
});
