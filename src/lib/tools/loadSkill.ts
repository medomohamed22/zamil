/** load_skill — fetch the full instructions of a skill listed in the system prompt. */

import { loadSkills } from "@/lib/skills/loader";
import type { Tool } from "@/lib/agent/types";

/** The same tool, also knowing the user's own saved skills. */
export function loadSkillToolFor(own: { name: string; body: string }[]): Tool {
  return {
    ...loadSkillTool,
    async run(args, ctx) {
      const name = String(args.name ?? "").trim();
      const mine = own.find((s) => s.name === name) ?? own.find((s) => s.name.toLowerCase() === name.toLowerCase());
      return mine ? { text: `The user's own saved skill:\n${mine.body}`, skill: mine.name } : loadSkillTool.run(args, ctx);
    },
  };
}

export const loadSkillTool: Tool = {
  name: "load_skill",
  description:
    "Load the full instructions of one of the skills listed under '# Skills' in your instructions. " +
    "Call it BEFORE starting a task that matches a skill's description, then follow the instructions it returns.",
  parameters: {
    type: "object",
    properties: { name: { type: "string", description: "The skill name, exactly as listed." } },
    required: ["name"],
    additionalProperties: false,
  },
  maxResultChars: 16_000,
  preview: (args) => (typeof args.name === "string" ? args.name : undefined),
  async run(args) {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    const skills = loadSkills();
    const skill = skills.find((s) => s.name === name);
    if (!skill) {
      throw new Error(`No skill named "${name}". Available: ${skills.map((s) => s.name).join(", ")}.`);
    }
    return { text: skill.body };
  },
};
