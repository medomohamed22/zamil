/**
 * The workshop: a Linux machine of its own for each chat, with real design and document
 * programs, on Vercel Sandbox. Every machine is a copy of a prepared one (workshop/setup.sh), has no
 * network at all, holds nothing of ours, and disappears after a few quiet minutes; what it made is kept
 * by us. On the free plan it stops when the month's time is used, and is never billed.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { APIError, Sandbox } from "@vercel/sandbox";

/** Change the number when workshop/setup.sh changes. */
const BASE = "zamil-workshop-v4";
export const WORK = "/work";
/** A machine lives this long after it was last used. */
const LIVE_MS = 5 * 60_000;
export const RUN_MS = 150_000;
/** The free plan runs ten machines at once. One unused for longer than any script can run is surely idle. */
const IDLE_MS = RUN_MS + 15_000;

/** Our own programs, brought to every copy. */
const HELPERS = ["design.py", "psd.py", "make.py", "templates.py", "photo.py", "logo.py", "office.py", "kit.py", "psd.cjs", "resvg.cjs"];
const file = (name: string) => readFileSync(join(process.cwd(), "workshop", name), "utf8");
const status = (e: unknown) => (e instanceof APIError ? e.response.status : 0);

export class WorkshopError extends Error {}

/** Make the prepared machine (only when it is missing: the first time, or if it expired). */
export async function prepareWorkshop(): Promise<void> {
  const box = await Sandbox.create({ name: BASE, resources: { vcpus: 2 }, timeout: 15 * 60_000, persistent: true, snapshotExpiration: 0, networkPolicy: "allow-all" });
  await box.writeFiles([{ path: "/tmp/setup.sh", content: file("setup.sh") }]);
  const r = await box.runCommand({ cmd: "bash", args: ["/tmp/setup.sh"], sudo: true });
  if (r.exitCode !== 0) {
    await box.delete().catch(() => undefined);
    throw new Error(`workshop setup: ${(await r.stderr()).slice(-300)}`);
  }
  await box.snapshot({ expiration: 0 });
}

let looked = false;
/** Once per running server: when this project has no prepared machine yet, make it now, before somebody waits for it. */
export async function warmWorkshop(): Promise<void> {
  if (looked || !process.env.VERCEL) return;
  looked = true;
  try {
    const there = await Sandbox.get({ name: BASE, resume: false }).catch((e: unknown) => {
      if (status(e) === 404) return null;
      throw e;
    });
    if (!there) await prepareWorkshop();
  } catch (e) {
    console.error(JSON.stringify({ event: "workshop_warm_failed", status: status(e), error: e instanceof Error ? e.message.slice(0, 200) : "" }));
  }
}

const nameOf = (uid: string, chat: string) => `ws-${createHash("sha256").update(`${uid}:${chat}`).digest("hex").slice(0, 32)}`;

/** All places are taken: close the machine nobody has used for longest. True when one was closed. */
async function closeIdlest(): Promise<boolean> {
  const { sandboxes } = await Sandbox.list({ limit: 50, sortBy: "createdAt" });
  // Every use sets a machine's end to LIVE_MS from then, so its end tells when it was last used.
  const idle = sandboxes
    .filter((b) => b.name.startsWith("ws-") && b.status === "running" && b.expiresAt)
    .map((b) => ({ name: b.name, unused: Date.now() + LIVE_MS - (b.expiresAt as number) }))
    .filter((b) => b.unused > IDLE_MS)
    .sort((a, b) => b.unused - a.unused)[0];
  if (!idle) return false;
  const box = await Sandbox.get({ name: idle.name, resume: false }).catch(() => null);
  await box?.stop().catch(() => undefined);
  return Boolean(box);
}

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((ok, fail) => {
    const t = setTimeout(ok, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), fail(signal.reason)), { once: true });
  });

/** The scenes for mockups are brought in only when one is made. */
export async function bringScenes(box: Sandbox, dir: string, names: string[], signal?: AbortSignal): Promise<void> {
  await box.writeFiles(names.map((n) => ({ path: `${WORK}/${dir}/mock-${n}.webp`, content: readFileSync(join(process.cwd(), "workshop", `mock-${n}.webp`)) })), { signal });
}

/** This chat's machine: the running one, or a fresh copy (then `fresh`: files of earlier must be brought again). */
export async function openWorkshop(uid: string, chat: string, later: (work: () => Promise<unknown>) => void, signal?: AbortSignal): Promise<{ box: Sandbox; fresh: boolean }> {
  const name = nameOf(uid, chat);
  const running = await Sandbox.get({ name, resume: false, signal }).catch(() => null);
  if (running?.status === "running") {
    // extendTimeout adds to what is left: only top it up, so a busy chat doesn't keep an idle machine for an hour.
    const left = (running.expiresAt?.getTime() ?? 0) - Date.now();
    if (left < LIVE_MS) await running.extendTimeout(LIVE_MS - left).catch(() => undefined);
    return { box: running, fresh: false };
  }
  // Copies are made only from a machine that is completely prepared (it has a snapshot then).
  const base = await Sandbox.get({ name: BASE, resume: false, signal }).catch((e: unknown) => {
    if (status(e) === 404) return null;
    throw new WorkshopError("The workshop didn't open. Try once more; if it fails again, say so.");
  });
  if (!base?.currentSnapshotId) {
    const stuck = base && Date.now() - base.createdAt.getTime() > 15 * 60_000;
    if (!base || stuck) {
      later(async () => {
        await base?.delete().catch(() => undefined);
        await prepareWorkshop().catch((x: Error) => console.error(JSON.stringify({ event: "workshop_setup_failed", error: x.message.slice(0, 300) })));
      });
    }
    throw new WorkshopError("The workshop is being prepared (only this once). Tell the user it is ready in about three minutes, and to ask again then. Don't do the work another way that would spoil the design.");
  }
  try {
    await running?.delete().catch(() => undefined);
    const copy = () => Sandbox.fork({ sourceSandbox: BASE, name, persistent: false, timeout: LIVE_MS, networkPolicy: "deny-all", resources: { vcpus: 2 }, signal });
    let box: Sandbox | undefined;
    for (let round = 0; !box; round++) {
      try {
        box = await copy();
      } catch (e) {
        if (status(e) !== 429 || round >= 6) throw e;
        if (!(await closeIdlest().catch(() => false))) await pause(6_000, signal);
      }
    }
    await box.writeFiles(HELPERS.map((name) => ({ path: `${WORK}/.${name}`, content: file(name) })));
    return { box, fresh: true };
  } catch (e) {
    console.error(JSON.stringify({ event: "workshop_open_failed", status: status(e), error: e instanceof Error ? e.message.slice(0, 300) : "" }));
    if (status(e) === 429) throw new WorkshopError("Many people are using the workshop this minute. Tell the user to ask again in two minutes, and that nothing was made. Don't do the work another way that would spoil the design.");
    if (status(e) === 402) throw new WorkshopError("The workshop has no free time left right now. Say so, and help with the other file tools.");
    throw new WorkshopError("The workshop didn't open. Try once more; if it fails again, say so.");
  }
}

/**
 * Without the system rights a command inherits here: they aren't needed, and with them the sandboxed picture
 * loader of Inkscape refuses to start (every picture in a pdf came out as "missing").
 * Run a script in the machine; what it wrote comes back, cut in the middle if long.
 */
export async function runInWorkshop(box: Sandbox, script: string, signal?: AbortSignal): Promise<{ code: number; out: string }> {
  const r = await box.runCommand({ cmd: "setpriv", args: ["--inh-caps=-all", "--ambient-caps=-all", "bash", "-c", `${script}\n`], cwd: WORK, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(RUN_MS)]) : AbortSignal.timeout(RUN_MS) });
  const out = (await r.output("both")).replace(/[^\S\n]+\n/g, "\n").trim();
  return { code: r.exitCode, out: out.length > 9_000 ? `${out.slice(0, 5_000)}\n… (${out.length - 9_000} characters left out) …\n${out.slice(-4_000)}` : out };
}
