/** Documents are looked at before the reply: pages as the reader sees them, and Excel files with their results in. Server only. */
import type { ProducedFile, Tool, ToolContext, ToolResult } from "@/lib/agent/types";
import { sharedLimit } from "@/lib/server/rateLimit";
import { openWorkshop, runInWorkshop, WORK } from "@/lib/server/workshop";
import { closeAfter, look, type Shared } from "./workshop";

const KINDS = /\.(pdf|docx|xlsx|pptx)$/i;
/** Looks per reply: the first version and two corrections. */
const MAX_LOOKS = 3;
const MAX_MS = 60_000;

interface Seen {
  file: ProducedFile;
  found: string[];
  pages: number;
  views: string[];
}

async function see(f: ProducedFile, o: Shared, ctx: ToolContext): Promise<Seen> {
  const kind = KINDS.exec(f.name)![1].toLowerCase();
  const { box } = await openWorkshop(o.uid, o.chat, o.later, ctx.signal);
  closeAfter(o, box);
  const dir = "proof";
  await box.writeFiles([{ path: `${WORK}/${dir}/file.${kind}`, content: Buffer.from(f.base64, "base64") }], { signal: ctx.signal });
  const r = await runInWorkshop(box, `cd ${dir} && rm -f calc.xlsx pages.png && office check file.${kind}${kind === "xlsx" ? " --calc calc.xlsx" : ""}`, ctx.signal);
  if (r.code !== 0) throw new Error(r.out.slice(-200));
  const info = JSON.parse(/\{[\s\S]*\}/.exec(r.out)?.[0] ?? "{}") as { found?: string[]; pages?: number; formulas?: number };
  let file = f;
  if (info.formulas) {
    const bytes = await box.readFileToBuffer({ path: `${dir}/calc.xlsx`, cwd: WORK }, { signal: ctx.signal });
    if (bytes?.length) file = { ...f, base64: bytes.toString("base64"), size: bytes.length };
  }
  return { file, found: info.found ?? [], pages: info.pages ?? 0, views: await look(box, [`${dir}/pages.png`], [], ctx) };
}

/** A photo used on two slides looks like nothing else was found. */
export function sameTwice(args: unknown): string | null {
  const seen = new Set<string>();
  for (const [, id] of JSON.stringify(args).matchAll(/"((?:web|img|upload)_[0-9a-z]{6,})"/g)) {
    if (seen.has(id)) return id;
    seen.add(id);
  }
  return null;
}

/** Wraps the tools that make or change documents. A look that fails never costs the user their file. */
export function proofed(o: Shared): (tool: Tool) => Tool {
  let looks = 0;
  let toldTwice = false;
  return (tool) => ({
    ...tool,
    async run(args, ctx): Promise<ToolResult> {
      const twice = tool.name === "create_pptx" && !toldTwice ? sameTwice(args) : null;
      if (twice) {
        toldTwice = true;
        throw new Error(`Not made yet: the picture ${twice} stands on more than one slide. Give each slide its own (search find_images once more with other words), or leave the picture off the second one. Then call create_pptx again.`);
      }
      const r = await tool.run(args, ctx);
      const f = r.files?.length === 1 ? r.files[0] : null;
      if (!f?.base64 || !KINDS.test(f.name) || f.size > 12_000_000 || looks >= MAX_LOOKS) return r;
      looks += 1;
      try {
        if (!(await sharedLimit("workshop", o.uid, 120, 3_600_000)).ok) return r;
        const signal = ctx.signal ? AbortSignal.any([ctx.signal, AbortSignal.timeout(MAX_MS)]) : AbortSignal.timeout(MAX_MS);
        const seen = await see(f, o, { ...ctx, signal });
        const last = looks >= MAX_LOOKS;
        const how = /_(made_file|docx|pdf|xlsx|pptx)$/.test(tool.name) && !/^edit_pdf$/.test(tool.name) ? "edit_made_file (its id above), all corrections in one call" : "this tool again";
        const advice = seen.found.length
          ? `A program looked at the finished pages and found: ${seen.found.join("; ")}. ${last ? "Don't correct it any more; if the user would notice it, say so in the reply." : `Correct what is really wrong with ${how}; the new version replaces this one. (Something the user's own file already had, or wanted that way, stays.)`}`
          : `Nothing wrong was found by the program.${last ? "" : ` Look yourself: anything cut off, crowded, almost empty or in the wrong place? Only then correct it with ${how}; otherwise answer now.`}`;
        return { ...r, files: [seen.file], text: `${r.text}\nThe picture shows its ${seen.pages} page(s) as the reader sees them. ${advice} The user has the file already: don't describe this check.`, viewImages: [...(r.viewImages ?? []), ...seen.views] };
      } catch (e) {
        if (ctx.signal?.aborted) throw e;
        console.error(JSON.stringify({ event: "proof_failed", tool: tool.name, error: e instanceof Error ? e.message.slice(0, 200) : "" }));
        return r;
      }
    },
  });
}
