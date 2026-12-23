import { describe, expect, it } from "vitest";
import { CLIENT_EVENTS, eventName, groupOf } from "@/lib/events";
import { FREE_TRIAL } from "@/lib/server/pi";
import { routeGroups } from "@/lib/tools";
import { goalAssistant, GOAL_IDS, GOALS } from "@/lib/welcome";

describe("welcome screen", () => {
  it("covers every goal, each countable on the dashboard", () => {
    expect(GOALS.map((g) => g.id)).toEqual([...GOAL_IDS]);
    for (const id of [...GOAL_IDS, "skip", "example"]) {
      expect(CLIENT_EVENTS as readonly string[]).toContain(`welcome_${id}`);
      expect(groupOf(`welcome_${id}`)).toBe("welcome");
      expect(eventName(`welcome_${id}`, "ar")).toMatch(/[\u0600-\u06FF]/);
    }
  });
  it("offers examples that work in the free trial", () => {
    for (const q of GOALS.flatMap((g) => [...g.examples.ar, ...g.examples.en])) {
      expect(q.length).toBeLessThan(FREE_TRIAL.inputChars);
      expect(routeGroups(q, false).filter((x) => ["apps", "image_editing", "research"].includes(x)), q).toEqual([]);
    }
  });
  it("suggests the matching assistant in the user's language", () => {
    expect(goalAssistant("study", "ar")?.name).toBe("مدرس");
    expect(goalAssistant("contracts", "en")?.name).toBe("Legal helper");
    expect(goalAssistant("everyday", "ar")).toBeNull();
    for (const g of GOALS) if (g.assistant) expect(goalAssistant(g.id, "ar"), g.id).not.toBeNull();
  });
});
