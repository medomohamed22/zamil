import { describe, expect, it } from "vitest";
import { isAdmin, isAdminUsername } from "@/lib/admin";

describe("admin", () => {
  it("lets only the owner in", () => {
    expect(isAdminUsername("medomohamed22", "")).toBe(true);
    expect(isAdminUsername("MedoMohamed22", "")).toBe(true);
    expect(isAdminUsername("someone", "")).toBe(false);
    expect(isAdminUsername(undefined, "")).toBe(false);
    expect(isAdminUsername("a", "a, b")).toBe(true);
    expect(isAdminUsername("medomohamed22", "a,b")).toBe(false);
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
