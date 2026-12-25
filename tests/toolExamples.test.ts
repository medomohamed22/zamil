import Ajv from "ajv";
import { describe, expect, it } from "vitest";
import { EVAL_TASKS } from "@/lib/ai/eval";
import type { Tool } from "@/lib/agent/types";
import { loadSkills } from "@/lib/skills/loader";
import { buildToolGroups, buildTools } from "@/lib/tools";
import { automationTools } from "@/lib/tools/automation";
import { recordTools } from "@/lib/tools/records";

/** Every {…} JSON object written in a description after "Example". */
function examples(text: string): string[] {
  const out: string[] = [];
  const from = text.search(/Examples?\b/);
  for (let i = from < 0 ? text.length : from; i < text.length; i++) {
    if (text[i] !== "{") continue;
    let depth = 0;
    let quoted = false;
    let j = i;
    for (; j < text.length; j++) {
      if (text[j] === "\\") { j++; continue; }
      if (text[j] === '"') quoted = !quoted;
      else if (!quoted && text[j] === "{") depth++;
      else if (!quoted && text[j] === "}" && !--depth) break;
    }
    out.push(text.slice(i, j + 1));
    i = j;
  }
  return out;
}

const env = { uid: "u", tier: "pro", tz: "Africa/Cairo", lang: "ar", turns: [], files: [], memories: [], kick: () => undefined } as unknown as Parameters<typeof automationTools>[0];
const tools: Tool[] = [
  ...buildTools({ webSearch: true, memory: true }),
  ...buildToolGroups().flatMap((g) => g.tools),
  ...automationTools(env),
  ...recordTools({ uid: "u", tz: "Africa/Cairo", max: 10, lists: [] }),
];
/** These show one item of a list, not the whole call. */
const PART: Record<string, string> = { create_pdf: "sections", create_docx: "sections", create_pptx: "slides" };

describe("examples in tool descriptions", () => {
  const ajv = new Ajv({ allErrors: true, strict: false });
  it("are valid calls of their own tool", () => {
    let n = 0;
    for (const t of tools)
      for (const e of examples(t.description)) {
        const value = JSON.parse(e) as unknown;
        const schema = t.parameters as { properties: Record<string, { items: object }> };
        const ok = ajv.compile(PART[t.name] ? schema.properties[PART[t.name]].items : schema);
        expect(ok(value), `${t.name}: ${e} ${ajv.errorsText(ok.errors)}`).toBe(true);
        n++;
      }
    expect(n).toBeGreaterThanOrEqual(18);
  });
});

describe("skills", () => {
  it("name only tools and skills that exist", () => {
    const known = new Set([...tools.map((t) => t.name), "run_code"]);
    const skills = loadSkills();
    const names = new Set(skills.map((s) => s.name));
    for (const s of skills) {
      for (const [w] of s.body.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)) if (!["image_id", "todo_list"].includes(w)) expect(known.has(w), `${s.name} mentions ${w}`).toBe(true);
      for (const [, w] of s.description.matchAll(/\(([a-z]+-[a-z]+)\)/g)) expect(names.has(w), `${s.name} points to ${w}`).toBe(true);
    }
  });
});

describe("live measurement set", () => {
  it("has about 40 everyday tasks, many of them where no tool is right, and unique ids", () => {
    const everyday = EVAL_TASKS.filter((t) => !t.hard);
    expect(everyday.length).toBeGreaterThanOrEqual(40);
    expect(everyday.filter((t) => t.noTool).length).toBeGreaterThanOrEqual(13);
    expect(new Set(EVAL_TASKS.map((t) => t.id)).size).toBe(EVAL_TASKS.length);
  });
});
