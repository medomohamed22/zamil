/**
 * Checks on files the agent just made: does it open, is anything missing or
 * left as a placeholder. No model call; the findings go back to the model.
 */
import { Script } from "node:vm";
import { extractFile, kindOf } from "@/lib/extract";
import type { ProducedFile } from "./types";

const PLACEHOLDER = /lorem ipsum|\[(?:insert|your|add|أدخل|ادخل|اكتب|ضع)[^\]\n]{0,40}\]|\bTODO\b|\bTBD\b|\bXXXX+\b|اكتب هنا|نص تجريبي/i;

/** Syntax errors in a page's inline scripts (compiled, never run). */
export function scriptErrors(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=|type\s*=\s*["']?(?:module|application|text\/(?!javascript))/i.test(m[1]) || !m[2].trim()) continue;
    try {
      new Script(m[2]);
    } catch (e) {
      const err = e as Error;
      const line = /evalmachine\.<anonymous>:(\d+)/.exec(err.stack ?? "")?.[1];
      out.push(`JavaScript error${line ? ` (script line ${line})` : ""}: ${err.message}`);
    }
  }
  return out;
}

export async function checkFile(f: ProducedFile): Promise<string[]> {
  if (!f.base64) return [];
  const problems: string[] = [];
  const bytes = new Uint8Array(Buffer.from(f.base64, "base64"));
  if (bytes.length === 0) return [`${f.name} is empty.`];
  if (f.mime === "text/html") {
    const html = Buffer.from(bytes).toString("utf8");
    return scriptErrors(html).map((e) => `${f.name}: ${e}`);
  }
  const kind = kindOf(f.name, f.mime);
  // Large files are skipped: reading them back would hold up the reply.
  if (!kind || bytes.length > 3_000_000) return [];
  try {
    const { text } = await extractFile(bytes, f.name, f.mime);
    if (!text.replace(/--- page \d+ ---/g, "").trim()) problems.push(`${f.name} has no readable text.`);
    const hit = PLACEHOLDER.exec(text);
    if (hit) problems.push(`${f.name} still has placeholder text: "${hit[0].slice(0, 60)}". Replace it with real content.`);
    if (/\uFFFD{2,}/.test(text)) problems.push(`${f.name} has unreadable characters.`);
  } catch {
    problems.push(`${f.name} could not be opened. Make it again.`);
  }
  return problems;
}

export async function checkFiles(files: ProducedFile[]): Promise<string[]> {
  return (await Promise.all(files.slice(0, 4).map((f) => checkFile(f).catch(() => [])))).flat();
}
