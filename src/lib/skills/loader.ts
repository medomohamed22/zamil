/**
 * Skills = instructions the model loads on demand (like Claude Skills).
 * Each skill is skills/<name>/SKILL.md with a small frontmatter:
 *   ---
 *   name: image-prompting
 *   description: When to use it (this is all the model sees up front).
 *   ---
 *   …full instructions…
 * Only names + descriptions go into the system prompt; load_skill returns
 * the body when the model decides it needs it, which keeps prompts small.
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export interface Skill {
  name: string;
  description: string;
  body: string;
}

export function parseSkill(source: string): Skill | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source);
  if (!m) return null;
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-zA-Z_-]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, "");
  }
  if (!meta.name || !meta.description) return null;
  return { name: meta.name, description: meta.description, body: m[2].trim() };
}

let cache: Skill[] | null = null;

/** Load all skills from <cwd>/skills (bundled via outputFileTracingIncludes).
 * Paths stay statically scoped to the skills folder so the build traces
 * only that folder. */
export function loadSkills(): Skill[] {
  if (cache) return cache;
  const out: Skill[] = [];
  let entries: string[] = [];
  try {
    entries = readdirSync(path.join(process.cwd(), "skills"));
  } catch {
    return out;
  }
  for (const entry of entries.sort()) {
    if (!/^[a-z0-9-]+$/.test(entry)) continue;
    try {
      const skill = parseSkill(readFileSync(path.join(process.cwd(), "skills", entry, "SKILL.md"), "utf8"));
      if (skill) out.push(skill);
    } catch {
      // Not a skill folder.
    }
  }
  cache = out;
  return out;
}
