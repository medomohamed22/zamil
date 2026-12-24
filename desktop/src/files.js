"use strict";
/**
 * What Zamil can do in the opened folders. Reading is free; every change goes through `approve`
 * and is written down in the journal with a copy of what was there, so it can be undone.
 */
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { Refused } = require("./guard");

const MAX_READ = 2 * 1024 * 1024;
const MAX_WRITE = 60 * 1024 * 1024;
const SKIP = new Set(["node_modules", ".git", "$RECYCLE.BIN", "System Volume Information", ".next", "dist", "__pycache__", ".venv"]);
const TEXT = /\.(txt|md|csv|tsv|json|js|mjs|cjs|ts|tsx|jsx|py|html?|css|scss|xml|ya?ml|toml|ini|cfg|log|sql|java|kt|c|h|cpp|cs|go|rs|php|rb|srt|vtt|svg|tex|rtf|gitignore)$/i;
/** A name in the approval window keeps its own direction. */
const iso = (s) => `\u2068${s}\u2069`;
const sizeText = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);

/** Arabic Windows files are often in the old code page. */
function decode(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    if (buf.subarray(0, 4096).includes(0)) throw new Refused("That isn't a text file.");
    return new TextDecoder("windows-1256").decode(buf);
  }
}

class Files {
  /**
   * @param {{ guard, dataDir: string, trash: (p: string) => Promise<void>, approve: (o: { title: string, lines: string[], danger?: boolean }) => Promise<boolean> }} o
   */
  constructor(o) {
    Object.assign(this, o);
    this.backups = path.join(o.dataDir, "backups");
    this.journalFile = path.join(o.dataDir, "journal.json");
    try {
      this.journal = JSON.parse(fs.readFileSync(this.journalFile, "utf8"));
    } catch {
      this.journal = [];
    }
  }

  async *walk(dir, depth = 12) {
    let items;
    try {
      items = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of items) {
      // Links are listed but never entered.
      if (d.name.startsWith("~$") || SKIP.has(d.name)) continue;
      const p = path.join(dir, d.name);
      try {
        this.guard.check(p);
      } catch {
        continue;
      }
      yield { p, dir: d.isDirectory(), link: d.isSymbolicLink() };
      if (d.isDirectory() && depth > 1) yield* this.walk(p, depth - 1);
    }
  }
  start(p) {
    return p && p !== "." ? [this.guard.check(p)] : this.guard.roots().map((r) => this.guard.check(r));
  }

  async list({ path: p, deep = false }) {
    const out = [];
    let more = 0;
    for (const root of this.start(p))
      for await (const f of this.walk(root, deep ? 8 : 1)) {
        if (out.length >= 400) { more++; if (more > 5000) break; continue; }
        const s = await fsp.stat(f.p).catch(() => null);
        if (s) out.push(`${this.guard.show(f.p)}${f.dir ? "/" : `  ${sizeText(s.size)}  ${s.mtime.toISOString().slice(0, 10)}`}`);
      }
    return { text: `${out.join("\n") || "(empty)"}${more ? `\n…and ${more} more. Use find to narrow down.` : ""}` };
  }

  /** By name (with * wildcards), text inside, kind, size or age; also equal files. */
  async find({ path: p, name, text, larger_mb, older_days, newer_days, duplicates }) {
    const re = name ? new RegExp(name.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*"), "i") : null;
    const want = text?.toLowerCase();
    const hits = [], bySize = new Map();
    let seen = 0;
    const end = Date.now() + 45_000;
    for (const root of this.start(p))
      for await (const f of this.walk(root)) {
        if (Date.now() > end || hits.length >= 300) break;
        if (f.dir || f.link) { if (f.dir && re && !want && re.test(path.basename(f.p))) hits.push(`${this.guard.show(f.p)}/`); continue; }
        seen++;
        if (re && !re.test(path.basename(f.p))) continue;
        const s = await fsp.stat(f.p).catch(() => null);
        if (!s) continue;
        const age = (Date.now() - s.mtimeMs) / 86_400_000;
        if ((larger_mb && s.size < larger_mb * 1048576) || (older_days && age < older_days) || (newer_days && age > newer_days)) continue;
        if (duplicates) { if (s.size) bySize.set(s.size, [...(bySize.get(s.size) ?? []), f.p]); continue; }
        if (want) {
          if (s.size > MAX_READ || !TEXT.test(f.p)) continue;
          let body;
          try { body = decode(await fsp.readFile(f.p)); } catch { continue; }
          body.split("\n").forEach((l, i) => { if (hits.length < 300 && l.toLowerCase().includes(want)) hits.push(`${this.guard.show(f.p)}:${i + 1}: ${l.trim().slice(0, 160)}`); });
        } else hits.push(`${this.guard.show(f.p)}  ${sizeText(s.size)}  ${s.mtime.toISOString().slice(0, 10)}`);
      }
    if (duplicates) {
      for (const [size, list] of bySize) {
        if (list.length < 2) continue;
        const same = new Map();
        for (const f of list) {
          const h = await hashFile(f).catch(() => null);
          if (h) same.set(h, [...(same.get(h) ?? []), f]);
        }
        for (const g of same.values()) if (g.length > 1) hits.push(`${sizeText(size)} each: ${g.map((f) => this.guard.show(f)).join(" = ")}`);
        if (hits.length >= 300 || Date.now() > end) break;
      }
    }
    return { text: `${hits.join("\n") || "Nothing found."}\n(${seen} files looked at${Date.now() > end ? "; stopped after 45 s, narrow it down" : ""})` };
  }

  async read({ path: p, from_line = 1, lines = 400 }) {
    const full = this.guard.check(p);
    const s = await fsp.stat(full);
    if (s.isDirectory()) return this.list({ path: p });
    if (s.size > MAX_READ) throw new Refused(`The file is ${sizeText(s.size)}; only text up to 2 MB is read. Use find with text, or python on it.`);
    const all = decode(await fsp.readFile(full)).split(/\r?\n/);
    const part = all.slice(from_line - 1, from_line - 1 + Math.min(lines, 1500));
    return { text: `${this.guard.show(full)} (${all.length} lines)\n${part.map((l, i) => `${from_line + i}\t${l}`).join("\n")}` };
  }
  /** Bytes for the page: documents to the AI, data to Python, video to the studio. */
  async bytes({ path: p, max = 600 * 1024 * 1024 }) {
    const full = this.guard.check(p);
    const s = await fsp.stat(full);
    if (!s.isFile() || s.size > max) throw new Refused(`"${path.basename(full)}" is too large or not a file.`);
    return { name: path.basename(full), data: await fsp.readFile(full) };
  }

  /* ------------------------------ Changes ------------------------------ */

  async keep(id, full) {
    if (!fs.existsSync(full)) return null;
    const s = await fsp.stat(full);
    if (s.size > 300 * 1048576) return null;
    const to = path.join(this.backups, id, crypto.randomBytes(5).toString("hex"));
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.copyFile(full, to);
    return to;
  }
  async record(id, title, steps) {
    this.journal.push({ id, at: Date.now(), title, steps });
    // Copies older than 30 days, or beyond the last 200 changes, go.
    const old = this.journal.filter((j, i) => i < this.journal.length - 200 || Date.now() - j.at > 30 * 86_400_000);
    this.journal = this.journal.filter((j) => !old.includes(j));
    for (const j of old) await fsp.rm(path.join(this.backups, j.id), { recursive: true, force: true });
    await fsp.mkdir(this.dataDir, { recursive: true });
    await fsp.writeFile(this.journalFile, JSON.stringify(this.journal));
  }
  async ask(title, lines, danger) {
    if (!(await this.approve({ title, lines, danger }))) throw new Refused("The user didn't allow it. Don't try again another way; ask what they prefer.");
  }
  async put(full, data) {
    await fsp.mkdir(path.dirname(full), { recursive: true });
    // Written beside it first: a crash never leaves half a file.
    const tmp = path.join(path.dirname(full), `.zamil-${crypto.randomBytes(6).toString("hex")}.tmp`);
    try {
      await fsp.writeFile(tmp, data, { flag: "wx" });
      await fsp.rename(tmp, full);
    } finally {
      await fsp.rm(tmp, { force: true });
    }
  }

  /** One question for a long job (300 pictures): the exact names now, their contents in pieces after. */
  async plan({ paths, title }) {
    if (!Array.isArray(paths) || !paths.length || paths.length > 3000) throw new Refused("Give 1 to 3000 paths.");
    const list = paths.map((p) => this.guard.check(p, { write: true }));
    await this.ask("write", list.map((f) => `${fs.existsSync(f) ? "↻" : "+"} ${iso(this.guard.show(f))}`), list.some((f) => fs.existsSync(f)));
    const token = crypto.randomBytes(12).toString("hex");
    this.plans ??= new Map();
    this.plans.set(token, { left: new Set(list), until: Date.now() + 3_600_000, title: title ?? "" });
    return { token };
  }
  /** files: [{ path, text | data }] */
  async write({ files, token }) {
    if (!Array.isArray(files) || !files.length || files.length > 100) throw new Refused("Give 1 to 100 files.");
    const jobs = files.map((f) => ({ full: this.guard.check(f.path, { write: true }), data: typeof f.text === "string" ? Buffer.from(f.text, "utf8") : Buffer.from(f.data) }));
    if (jobs.reduce((n, j) => n + j.data.length, 0) > MAX_WRITE) throw new Refused("Too much at once (60 MB).");
    for (const j of jobs) if (fs.existsSync(j.full) && fs.statSync(j.full).isDirectory()) throw new Refused(`${this.guard.show(j.full)} is a folder.`);
    const lines = jobs.map((j) => `${fs.existsSync(j.full) ? "↻" : "+"} ${iso(this.guard.show(j.full))}  (${iso(sizeText(j.data.length))})`);
    const plan = token ? this.plans?.get(token) : null;
    if (token) {
      if (!plan || plan.until < Date.now() || !jobs.every((j) => plan.left.has(j.full))) throw new Refused("That isn't what the user allowed.");
      for (const j of jobs) plan.left.delete(j.full);
    } else await this.ask("write", lines, jobs.some((j) => fs.existsSync(j.full)));
    const id = crypto.randomBytes(8).toString("hex"), steps = [];
    try {
      for (const j of jobs) {
        const backup = await this.keep(id, j.full);
        steps.push({ kind: "write", to: j.full, backup });
        await this.put(j.full, j.data);
      }
    } finally {
      await this.record(id, `write ${jobs.length}`, steps);
    }
    return { text: `Saved:\n${lines.join("\n").replace(/[\u2068\u2069]/g, "")}`, undo: id };
  }
  async edit({ path: p, edits }) {
    const full = this.guard.check(p, { write: true });
    let text = decode((await this.bytes({ path: p, max: MAX_READ })).data);
    const crlf = text.includes("\r\n");
    if (crlf) text = text.replace(/\r\n/g, "\n");
    const lines = [];
    (edits ?? []).forEach((e, i) => {
      const find = String(e.find ?? "").replace(/\r\n/g, "\n"), n = find ? text.split(find).length - 1 : 0;
      if (n !== 1 && !(e.all && n > 0)) throw new Refused(`Edit ${i + 1}: "find" must match exactly once (it matches ${n} times). Read the file again.`);
      text = text.split(find).join(String(e.replace ?? "").replace(/\r\n/g, "\n"));
      lines.push(`− ${find.trim().slice(0, 120)}`, `+ ${String(e.replace ?? "").trim().slice(0, 120)}`);
    });
    if (!lines.length) throw new Refused("Give edits.");
    await this.ask("edit", [iso(this.guard.show(full)), ...lines.slice(0, 24)], true);
    const id = crypto.randomBytes(8).toString("hex"), backup = await this.keep(id, full);
    await this.put(full, Buffer.from(crlf ? text.replace(/\n/g, "\r\n") : text, "utf8"));
    await this.record(id, `edit ${path.basename(full)}`, [{ kind: "write", to: full, backup }]);
    return { text: `Changed ${this.guard.show(full)}.`, undo: id };
  }
  /** Move or rename many at once; nothing is ever overwritten. */
  async move({ moves }) {
    if (!Array.isArray(moves) || !moves.length || moves.length > 1000) throw new Refused("Give 1 to 1000 moves.");
    const taken = new Set();
    const jobs = moves.map((m) => {
      const from = this.guard.check(m.from, { write: true }), to = this.guard.check(m.to, { write: true });
      if (!fs.existsSync(from)) throw new Refused(`There is no ${m.from}.`);
      const key = to.toLowerCase();
      if ((fs.existsSync(to) && from.toLowerCase() !== key) || taken.has(key)) throw new Refused(`${m.to} already exists. Choose another name.`);
      if (to.toLowerCase().startsWith(from.toLowerCase() + path.sep)) throw new Refused("A folder can't go inside itself.");
      taken.add(key);
      return { from, to };
    });
    await this.ask("move", jobs.map((j) => `${iso(this.guard.show(j.from))} → ${iso(this.guard.show(j.to))}`));
    const id = crypto.randomBytes(8).toString("hex"), steps = [];
    try {
      for (const j of jobs) {
        await fsp.mkdir(path.dirname(j.to), { recursive: true });
        await fsp.rename(j.from, j.to);
        steps.push({ kind: "move", from: j.from, to: j.to });
      }
    } finally {
      await this.record(id, `move ${steps.length}`, steps);
    }
    return { text: `Moved ${steps.length}.`, undo: id };
  }
  /** Always the Recycle Bin, never gone for good. */
  async remove({ paths }) {
    if (!Array.isArray(paths) || !paths.length || paths.length > 500) throw new Refused("Give 1 to 500 paths.");
    const list = paths.map((p) => this.guard.check(p, { write: true }));
    for (const f of list) if (!fs.existsSync(f)) throw new Refused(`There is no ${this.guard.show(f)}.`);
    await this.ask("trash", list.map((f) => iso(this.guard.show(f))), true);
    for (const f of list) await this.trash(f);
    await this.record(crypto.randomBytes(8).toString("hex"), `trash ${list.length}`, []);
    return { text: `Moved ${list.length} to the Recycle Bin. The user can restore them there.` };
  }
  /** Put back what the last change (or a given one) replaced. */
  async undo({ id } = {}) {
    const j = id ? this.journal.find((x) => x.id === id) : [...this.journal].reverse().find((x) => x.steps.length && !x.undone);
    if (!j || !j.steps.length || j.undone) throw new Refused("There is nothing to undo.");
    await this.ask("undo", j.steps.map((s) => (s.kind === "move" ? `${this.guard.show(s.to)} → ${this.guard.show(s.from)}` : `${s.backup ? "↻" : "✕"} ${this.guard.show(s.to)}`)));
    for (const s of [...j.steps].reverse()) {
      const to = this.guard.check(s.to, { write: true });
      if (s.kind === "move") {
        const from = this.guard.check(s.from, { write: true });
        if (fs.existsSync(from) && from.toLowerCase() !== to.toLowerCase()) throw new Refused(`${this.guard.show(from)} exists again; undo by hand.`);
        await fsp.mkdir(path.dirname(from), { recursive: true });
        await fsp.rename(to, from);
      } else if (s.backup) await this.put(to, await fsp.readFile(s.backup));
      else if (fs.existsSync(to)) await this.trash(to);
    }
    j.undone = true;
    await fsp.writeFile(this.journalFile, JSON.stringify(this.journal));
    return { text: `Undone: ${j.steps.length} change(s).` };
  }
}

function hashFile(p) {
  return new Promise((ok, fail) => {
    const h = crypto.createHash("sha1");
    fs.createReadStream(p).on("data", (d) => h.update(d)).on("end", () => ok(h.digest("hex"))).on("error", fail);
  });
}

module.exports = { Files, decode };
