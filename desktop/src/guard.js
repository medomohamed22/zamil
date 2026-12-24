"use strict";
/**
 * Which files Zamil may touch. Every path from the chat goes through here, in the main process:
 * the web page, the model and the server can't get around it.
 *   - only inside folders the person picked in Windows' own dialog
 *   - links and junctions are followed first, so a link inside can't lead outside
 *   - keys, wallets, passwords and system files are closed even inside
 */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

class Refused extends Error {}

/** Files that hold secrets, whatever folder they are in. */
const SECRET = [
  /^\.env(\..*)?$/i, /\.(pem|key|pfx|p12|kdbx?|keystore|jks|ovpn|ppk|gpg|asc)$/i, /^id_(rsa|dsa|ecdsa|ed25519)/i,
  /wallet|passphrase|seed[ _-]?phrase|mnemonic|عبارة[ _-]?(المرور|الاسترداد)|كلمات[ _-]?السر/i, /^(login data|cookies|key4\.db|logins\.json|web data|local state)$/i, /^\.(ssh|aws|gnupg|azure|kube|docker)$/i,
  /^(credentials|secrets?)(\.(json|ya?ml|txt|ini))?$/i, /^ntuser\.dat/i,
];
/** Files Windows would run when opened: Zamil never writes them. */
const RUNS = /\.(exe|msi|msix|appx|bat|cmd|com|scr|pif|ps1|psm1|psd1|vbs|vbe|wsf|wsh|hta|lnk|url|reg|cpl|dll|sys|jar|gadget|inf|application|appref-ms|scf|library-ms|search-ms|settingcontent-ms|desktop|sh)$/i;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

const isWin = process.platform === "win32";
const norm = (p) => (isWin ? path.resolve(p).toLowerCase() : path.resolve(p));
const inside = (root, p) => {
  const r = path.relative(norm(root), norm(p));
  return r === "" || (!r.startsWith("..") && !path.isAbsolute(r));
};

/** Folders too wide or too sensitive to hand over whole. Returns a reason, or null when fine. */
function badRoot(dir) {
  const p = norm(dir), home = norm(os.homedir());
  if (path.parse(p).root === p) return "drive";
  if (/^\\\\/.test(dir)) return "network";
  const system = [process.env.SystemRoot, process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramData, ...(isWin ? [] : ["/etc", "/usr", "/bin", "/var"])].filter(Boolean);
  if (system.some((s) => inside(s, p) || inside(p, s))) return "system";
  if (p === home || inside(p, home)) return "home";
  const app = [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean);
  if (app.some((s) => inside(s, p) || inside(p, s))) return "appdata";
  if (path.basename(p).startsWith(".")) return "hidden";
  return null;
}

/** The real place of a path that may not exist yet (its nearest existing parent is resolved). */
function real(p) {
  let head = path.resolve(p);
  const tail = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(head), ...tail);
    } catch {
      // A broken link is still a link: never follow it by name.
      try {
        if (fs.lstatSync(head).isSymbolicLink()) throw new Refused("That path is a broken link.");
      } catch (e) {
        if (e instanceof Refused) throw e;
      }
      const up = path.dirname(head);
      if (up === head) throw new Refused("That path doesn't exist.");
      tail.unshift(path.basename(head));
      head = up;
    }
  }
}

const secret = (p) => path.resolve(p).split(/[\\/]/).some((part) => SECRET.some((re) => re.test(part)));

class Guard {
  /** @param {() => string[]} roots the folders the person picked */
  constructor(roots) {
    this.roots = roots;
  }
  /** "Reports/a.txt" or a full path → the real full path, or Refused. */
  check(input, { write = false } = {}) {
    if (typeof input !== "string" || !input.trim() || input.length > 1000 || /[\0-\x1f]/.test(input)) throw new Refused("Give a file path.");
    const roots = this.roots();
    if (!roots.length) throw new Refused("No folder is open. Ask the user to choose one with the folder button.");
    const text = input.trim();
    if (/^\\\\|^\/\/|^[a-z]{2,}:|^[a-z]:(?![\\/])/i.test(text)) throw new Refused("Network and device paths are not allowed.");
    // Marks that turn text around could show "report.txt" for another name in the approval window.
    if (/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(text)) throw new Refused("Hidden direction marks are not allowed in a file name.");
    const body = text.replace(/^[a-z]:/i, "");
    // "file.txt:stream" hides data in Windows; a trailing dot or space names another file.
    if (body.includes(":")) throw new Refused("':' is not allowed in a file name.");
    for (const part of body.split(/[\\/]/)) {
      if (part === "." || part === "..") continue;
      if (RESERVED.test(part) || (part && /[. ]$/.test(part))) throw new Refused(`"${part}" is not a valid file name.`);
      if (write && /[<>"|?*]/.test(part)) throw new Refused(`"${part}" has characters Windows doesn't allow.`);
    }
    const candidates = path.isAbsolute(text) ? [text] : roots.map((r) => path.join(r, text));
    const found = candidates.find((c) => fs.existsSync(c)) ?? candidates[0];
    const full = real(found);
    if (!roots.some((r) => inside(real(r), full))) throw new Refused("That is outside the folders the user opened for Zamil.");
    if (secret(full)) throw new Refused("That file may hold keys, wallet words or passwords. Zamil never opens such files.");
    if (write && RUNS.test(full)) throw new Refused("Zamil doesn't create or change programs and scripts that Windows runs on a double click.");
    if (write && roots.some((r) => norm(real(r)) === norm(full))) throw new Refused("The opened folder itself can't be changed.");
    return full;
  }
  /** Shown to the model and the person: relative to its folder. */
  show(full) {
    const roots = this.roots();
    const root = roots.find((r) => inside(real(r), full));
    if (!root) return full;
    const rel = path.relative(real(root), full).split(path.sep).join("/");
    return roots.length > 1 ? `${path.basename(root)}/${rel}` : rel || ".";
  }
}

module.exports = { Guard, Refused, badRoot, secret, inside, real };
