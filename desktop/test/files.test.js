"use strict";
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Guard, badRoot } = require("../src/guard");
const { Files } = require("../src/files");

let dir, out, asked, allow, f, guard, trashed;
const put = (p, t = "x") => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), t); };
const get = (p) => fs.readFileSync(path.join(dir, p), "utf8");
beforeEach(() => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "zamil-")));
  dir = path.join(base, "شغل");
  out = path.join(base, "outside");
  fs.mkdirSync(dir);
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, "private.txt"), "secret");
  asked = [];
  trashed = [];
  allow = true;
  guard = new Guard(() => [dir]);
  f = new Files({ guard, dataDir: path.join(base, "data"), trash: async (p) => { trashed.push(p); fs.rmSync(p, { recursive: true }); }, approve: async (o) => { asked.push(o); return allow; } });
});
const refused = (fn, re) => assert.rejects(async () => fn(), re);

test("nothing outside the opened folder can be reached", async () => {
  fs.symlinkSync(out, path.join(dir, "link"));
  fs.symlinkSync(path.join(out, "private.txt"), path.join(dir, "l.txt"));
  fs.symlinkSync(path.join(out, "new.txt"), path.join(dir, "broken.txt"));
  for (const p of ["../outside/private.txt", path.join(out, "private.txt"), "link/private.txt", "l.txt", "a/../../outside/private.txt", "/etc/passwd"]) await refused(() => f.read({ path: p }), /outside/);
  for (const p of ["../x.txt", "link/x.txt", "l.txt", "broken.txt"]) await refused(() => f.write({ files: [{ path: p, text: "x" }] }), /outside|broken link/);
  for (const p of ["\\\\server\\share\\a", "//server/a", "file:///etc/passwd", "a.txt:hidden", "con", "NUL.txt", "a\0b", "C:p.txt", "invoice\u202Etxt.js", "name.", ""]) await refused(() => f.write({ files: [{ path: p, text: "x" }] }), /./);
  assert.equal(fs.readFileSync(path.join(out, "private.txt"), "utf8"), "secret");
  assert.equal(asked.length, 0);
  assert.ok(!(await f.find({ name: "private" })).text.includes("private.txt"));
});
test("a folder with the same beginning is still outside", async () => {
  fs.mkdirSync(`${dir}2`);
  fs.writeFileSync(path.join(`${dir}2`, "a.txt"), "x");
  await refused(() => f.read({ path: path.join(`${dir}2`, "a.txt") }), /outside/);
});
test("keys and wallets stay closed, and programs are never written", async () => {
  for (const p of [".env", "id_rsa", "My Wallet.txt", "a/passphrase.txt", "كلمات السر.txt", "x.kdbx", ".ssh/config"]) {
    put(p, "TOP");
    await refused(() => f.read({ path: p }), /never opens/);
    assert.ok(!(await f.list({ deep: true })).text.includes(path.basename(p)));
  }
  assert.ok(!(await f.find({ text: "TOP" })).text.includes("TOP"));
  for (const p of ["a.exe", "a.bat", "b/a.PS1", "x.lnk", "a.vbs"]) await refused(() => f.write({ files: [{ path: p, text: "x" }] }), /double click/);
  put("run.txt");
  await refused(() => f.move({ moves: [{ from: "run.txt", to: "run.exe" }] }), /double click/);
});
test("too wide or system folders can't be opened", () => {
  assert.equal(badRoot("/"), "drive");
  assert.equal(badRoot(os.homedir()), "home");
  assert.equal(badRoot(path.dirname(os.homedir())) !== null, true);
  assert.equal(badRoot("/etc/nginx"), "system");
  assert.equal(badRoot("\\\\srv\\x"), "network");
  assert.equal(badRoot(dir), null);
});
test("a refusal changes nothing", async () => {
  put("a.txt", "قديم");
  allow = false;
  await refused(() => f.write({ files: [{ path: "a.txt", text: "new" }, { path: "b.txt", text: "x" }] }), /didn't allow/);
  await refused(() => f.edit({ path: "a.txt", edits: [{ find: "قديم", replace: "جديد" }] }), /didn't allow/);
  await refused(() => f.move({ moves: [{ from: "a.txt", to: "c.txt" }] }), /didn't allow/);
  await refused(() => f.remove({ paths: ["a.txt"] }), /didn't allow/);
  assert.deepEqual(fs.readdirSync(dir), ["a.txt"]);
  assert.equal(get("a.txt"), "قديم");
});
test("every change can be undone", async () => {
  put("a.txt", "one\r\ntwo\r\n");
  await f.edit({ path: "a.txt", edits: [{ find: "one\ntwo", replace: "واحد\nاتنين" }] });
  assert.equal(get("a.txt"), "واحد\r\nاتنين\r\n");
  await f.write({ files: [{ path: "a.txt", text: "gone" }, { path: "new/b.txt", text: "b" }] });
  await f.move({ moves: [{ from: "new/b.txt", to: "sorted/ب.txt" }] });
  assert.equal(get("sorted/ب.txt"), "b");
  await f.undo();
  assert.equal(get("new/b.txt"), "b");
  await f.undo();
  assert.equal(get("a.txt"), "واحد\r\nاتنين\r\n");
  assert.equal(fs.existsSync(path.join(dir, "new/b.txt")), false);
  await f.undo();
  assert.equal(get("a.txt"), "one\r\ntwo\r\n");
  await refused(() => f.undo(), /nothing to undo/);
  assert.equal(asked.filter((a) => a.title === "undo").length, 3);
});
test("moves never overwrite, and a folder can't swallow itself", async () => {
  put("a.txt", "a");
  put("b.txt", "b");
  put("d/x.txt");
  await refused(() => f.move({ moves: [{ from: "a.txt", to: "b.txt" }] }), /already exists/);
  await refused(() => f.move({ moves: [{ from: "a.txt", to: "c.txt" }, { from: "b.txt", to: "C.txt" }] }), /already exists/);
  await refused(() => f.move({ moves: [{ from: "d", to: "d/e" }] }), /inside itself/);
  assert.equal(get("b.txt"), "b");
});
test("finding: names, words, size and equal files", async () => {
  put("تقارير/يناير.csv", "المبلغ,150\n");
  put("copy1.txt", "same content");
  put("deep/copy2.txt", "same content");
  put("other.txt", "same length!");
  put("node_modules/x.txt", "same content");
  fs.writeFileSync(path.join(dir, "old.txt"), Buffer.from([0xe3, 0xd1, 0xcd, 0xc8, 0xc7])); // "مرحبا" in windows-1256
  assert.match((await f.find({ name: "*.csv" })).text, /تقارير\/يناير\.csv/);
  assert.match((await f.find({ text: "المبلغ" })).text, /يناير\.csv:1:/);
  assert.match((await f.find({ duplicates: true })).text, /copy1\.txt = deep\/copy2\.txt|deep\/copy2\.txt = copy1\.txt/);
  assert.ok(!(await f.find({ duplicates: true })).text.includes("other"));
  assert.match((await f.read({ path: "old.txt" })).text, /مرحبا/);
});
test("deleting goes to the Recycle Bin", async () => {
  put("a.txt");
  await f.remove({ paths: ["a.txt"] });
  assert.equal(trashed.length, 1);
  await refused(() => f.remove({ paths: ["."] }), /itself/);
});
test("a long job is asked once, for exactly those files", async () => {
  const { token } = await f.plan({ paths: ["out/1.jpg", "out/2.jpg"] });
  await f.write({ token, files: [{ path: "out/1.jpg", data: Buffer.from("a") }] });
  await refused(() => f.write({ token, files: [{ path: "out/3.jpg", text: "x" }] }), /isn't what/);
  await refused(() => f.write({ token, files: [{ path: "out/1.jpg", text: "again" }] }), /isn't what/);
  await refused(() => f.write({ token: "guess", files: [{ path: "out/2.jpg", text: "x" }] }), /isn't what/);
  assert.equal(asked.length, 1);
  assert.equal(get("out/1.jpg"), "a");
});
