import { describe, expect, it } from "vitest";
import { DEFAULT_CHAT_MODEL, isChatModel, resolveChatModel } from "@/lib/meta/models";

describe("resolveChatModel", () => {
  it("defaults to muse-ember-1.1", () => {
    expect(resolveChatModel()).toBe("muse-ember-1.1");
    expect(resolveChatModel(undefined, "", "  ")).toBe(DEFAULT_CHAT_MODEL);
  });
  it("maps the legacy unversioned id", () => {
    expect(resolveChatModel("muse-ember")).toBe("muse-ember-1.1");
  });
  it("keeps the first explicit choice", () => {
    expect(resolveChatModel("muse-spark-1.3", "muse-ember-1.0")).toBe("muse-spark-1.3");
  });
});

describe("isChatModel", () => {
  it("accepts chat families only", () => {
    expect(isChatModel("muse-ember-1.1")).toBe(true);
    expect(isChatModel("muse-wonder-1.0")).toBe(true);
    expect(isChatModel("muse-image-2.0")).toBe(false);
    expect(isChatModel("sam-3.1")).toBe(false);
  });
});
