import { describe, expect, it } from "vitest";
import { biggestDrop, CLIENT_EVENTS, eventName, featuresOf, groupOf } from "@/lib/events";

describe("usage counts", () => {
  it("turn a reply into feature names, each once", () => {
    expect(featuresOf({ tools: ["create_pdf", "create_docx", "COMPOSIO_MULTI_EXECUTE_TOOL", "calculate", "image_overlay"], documents: true, steered: true }).sort()).toEqual(["apps", "chat", "doc_in", "file_make", "image_edit", "steer"]);
  });
  it("have a name in both languages and only safe characters", () => {
    const all = [...CLIENT_EVENTS.filter((e) => e !== "open" && e !== "liked"), "open_pi", "stop_trial", "stop_long", ...["message", "image", "code", "smart", "app", "search", "deep"].map((k) => `stop_${k}`), ...featuresOf({ tools: ["web_search", "search_files", "deep_research"] })];
    for (const e of all) {
      expect(e).toMatch(/^[a-z_]{2,40}$/);
      expect(eventName(e, "ar"), e).not.toBe(e);
    }
    expect(eventName("err_upstream_error", "en")).toBe("Error: upstream_error");
  });
  it("go to the right card", () => {
    expect(["chat", "stop_trial", "stopped", "err_x", "view_plans", "open_web", "pay_start"].map(groupOf)).toEqual(["feature", "stop", "stop", "error", "place", "device", "other"]);
  });
  it("point at the step that loses most people, once there are enough", () => {
    expect(biggestDrop({ signup: 100, chat: 80, trial_done: 5, plans: 20, checkout: 8, paid: 6 })).toBe("plans");
    expect(biggestDrop({ signup: 3, chat: 0, trial_done: 0, plans: 0, checkout: 0, paid: 0 })).toBeNull();
  });
});
