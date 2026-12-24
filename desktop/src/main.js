"use strict";
/**
 * Zamil for Windows. The window shows the Zamil website; the website can ask for work in the
 * folders the person opened. Everything that protects the computer is here, in the main
 * process: which site may ask, which folders are open, and the approval window (drawn by this
 * app, so no web page can press its buttons or change what it says).
 */
const { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { Guard, Refused, badRoot } = require("./guard");
const { Files } = require("./files");

const test = !app.isPackaged;
const SITE = (test && process.env.ZAMIL_APP_URL) || "https://zamil-two.vercel.app";
const ORIGIN = new URL(SITE).origin;
/** Pi's own sign-in page may open inside the window; everything else goes to the browser. */
const SIGN_IN = new Set(["https://accounts.pinet.com", "https://accounts.minepi.com"]);

if (test && process.env.ZAMIL_DATA) app.setPath("userData", process.env.ZAMIL_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId("app.zamil.desktop");

const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
let settings = { folders: [], lang: "" };
const load = () => {
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), "utf8")) };
  } catch {
    // First start.
  }
  // A folder that was moved, or that is no longer allowed, is closed.
  settings.folders = settings.folders.filter((f) => typeof f === "string" && fs.existsSync(f) && !badRoot(f));
};
const save = () => {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings));
};
const ar = () => (settings.lang || app.getLocale()).startsWith("ar");

let win = null;
let files = null;
const allowed = new Set();

/* ------------------------------ Approval ------------------------------ */

const WORDS = {
  ar: { write: "زميل يريد حفظ ملفات", edit: "زميل يريد تعديل ملف", move: "زميل يريد نقل أو إعادة تسمية", trash: "زميل يريد نقل هذه إلى سلة المهملات", undo: "التراجع عن آخر تغيير", yes: "سماح", all: "سماح دائمًا حتى أغلق البرنامج", no: "رفض", count: "العدد: ", safe: "تُحفظ نسخة من القديم، ويمكنك التراجع.", bin: "يمكنك استعادتها من سلة المهملات." },
  en: { write: "Zamil wants to save files", edit: "Zamil wants to change a file", move: "Zamil wants to move or rename", trash: "Zamil wants to move these to the Recycle Bin", undo: "Undo the last change", yes: "Allow", all: "Always allow until I close Zamil", no: "Don't allow", count: "Items: ", safe: "A copy of the old version is kept, so you can undo.", bin: "You can restore them from the Recycle Bin." },
};
let asking = Promise.resolve();
/** One question at a time, in a window of its own. */
function approve(o) {
  const next = asking.then(() => question(o));
  asking = next.catch(() => false);
  return next;
}
function question({ title, lines, danger }) {
  // Deleting is asked every time.
  const always = title !== "trash" && title !== "undo";
  if (always && allowed.has(title)) return true;
  if (test && process.env.ZAMIL_APPROVE) return process.env.ZAMIL_APPROVE === "yes";
  const w = WORDS[ar() ? "ar" : "en"];
  return new Promise((done) => {
    const q = new BrowserWindow({
      parent: win ?? undefined, modal: Boolean(win), width: 560, height: Math.min(620, 250 + Math.min(lines.length, 14) * 26), resizable: true, minimizable: false, maximizable: false,
      title: "Zamil", autoHideMenuBar: true, show: false,
      webPreferences: { preload: path.join(__dirname, "approve-preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    let answer = false;
    const on = (e, a) => {
      if (e.sender !== q.webContents) return;
      if (a === "all" && always) allowed.add(title);
      answer = a === "yes" || (a === "all" && always);
      q.close();
    };
    ipcMain.on("approve:answer", on);
    q.on("closed", () => {
      ipcMain.off("approve:answer", on);
      done(answer);
    });
    q.webContents.on("will-navigate", (e) => e.preventDefault());
    q.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    q.loadFile(path.join(__dirname, "approve.html")).then(() => {
      q.webContents.send("approve:show", { rtl: ar(), title: w[title] ?? title, lines: lines.slice(0, 3000), danger: Boolean(danger), note: title === "trash" ? w.bin : w.safe, count: `${w.count}${lines.length}`, yes: w.yes, no: w.no, all: always ? w.all : "" });
      q.show();
      q.flashFrame(true);
    });
  });
}

/* -------------------------------- Bridge -------------------------------- */

/** Only the Zamil site itself, in the main frame of our window. */
const trusted = (e) => {
  try {
    return e.senderFrame === win?.webContents.mainFrame && new URL(e.senderFrame.url).origin === ORIGIN;
  } catch {
    return false;
  }
};
const folders = () => settings.folders.map((f) => ({ name: path.basename(f), path: f }));
async function choose() {
  const r = test && process.env.ZAMIL_PICK ? { filePaths: [process.env.ZAMIL_PICK] } : await dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"], title: ar() ? "اختر المجلد الذي يعمل فيه زميل" : "Choose the folder Zamil works in" });
  const dir = r.filePaths[0];
  if (!dir) return { folders: folders() };
  const bad = badRoot(fs.realpathSync.native(dir));
  if (bad) return { folders: folders(), error: bad };
  if (!settings.folders.includes(dir)) settings.folders = [...settings.folders, dir].slice(-5);
  save();
  return { folders: folders() };
}
const TOOLS = new Set(["list", "find", "read", "bytes", "write", "plan", "edit", "move", "remove", "undo"]);

function bridge() {
  const handle = (name, fn) =>
    ipcMain.handle(name, async (e, ...a) => {
      if (!trusted(e)) throw new Error("not allowed");
      return fn(...a);
    });
  handle("zamil:folders", () => ({ folders: folders() }));
  handle("zamil:choose", choose);
  handle("zamil:close", (p) => {
    settings.folders = settings.folders.filter((f) => f !== p);
    allowed.clear();
    save();
    return { folders: folders() };
  });
  handle("zamil:show", (p) => {
    if (settings.folders.includes(p)) void shell.openPath(p);
  });
  handle("zamil:lang", (l) => {
    settings.lang = l === "ar" ? "ar" : "en";
    save();
  });
  handle("zamil:tool", async (name, args) => {
    if (!TOOLS.has(name)) return { ok: false, error: "unknown tool" };
    try {
      return { ok: true, ...(await files[name](args && typeof args === "object" ? args : {})) };
    } catch (err) {
      const known = { ENOENT: "There is no such file.", EACCES: "Windows doesn't allow it.", EPERM: "Windows doesn't allow it.", EBUSY: "The file is open in another program. Ask the user to close it.", ENOSPC: "The disk is full." };
      return { ok: false, error: err instanceof Refused ? err.message : (known[err.code] ?? "It didn't work.") };
    }
  });
}

/* -------------------------------- Window -------------------------------- */

function open() {
  win = new BrowserWindow({
    width: 1180, height: 820, minWidth: 420, minHeight: 560, backgroundColor: "#000000", title: "Zamil", show: false,
    icon: path.join(__dirname, "..", "assets", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: true },
  });
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => {
    win = null;
  });
  const wc = win.webContents;
  wc.setUserAgent(`${wc.getUserAgent().replace(/ (Electron|zamil-desktop|Zamil)\/\S+/g, "")} ZamilDesktop/${app.getVersion()}`);
  const away = (url) => {
    try {
      if (new URL(url).protocol === "https:") void shell.openExternal(url);
    } catch {
      // Not a link.
    }
  };
  wc.setWindowOpenHandler(({ url }) => {
    away(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (e, url) => {
    const o = new URL(url).origin;
    if (o === ORIGIN || SIGN_IN.has(o) || url.startsWith("file:")) return;
    e.preventDefault();
    away(url);
  });
  wc.on("did-fail-load", (_e, code, _d, url, main) => {
    if (main && code !== -3 && url.startsWith(ORIGIN)) void win?.loadFile(path.join(__dirname, "offline.html"), { query: { lang: ar() ? "ar" : "en", to: `${SITE}/chat` } });
  });
  void win.loadURL(`${SITE}/chat`);
}

app.on("web-contents-created", (_e, c) => {
  c.on("will-attach-webview", (e) => e.preventDefault());
});
app.on("second-instance", () => {
  if (win?.isMinimized()) win.restore();
  win?.focus();
});
app.on("window-all-closed", () => app.quit());
app.whenReady().then(() => {
  load();
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: "Zamil", submenu: [{ role: "reload" }, { role: "zoomIn" }, { role: "zoomOut" }, { role: "resetZoom" }, { type: "separator" }, { role: "quit" }] },
      { role: "editMenu" },
    ]),
  );
  const OK = new Set(["media", "clipboard-sanitized-write", "clipboard-read", "notifications", "fullscreen", "geolocation"]);
  const own = (url) => {
    try {
      return new URL(url).origin === ORIGIN;
    } catch {
      return false;
    }
  };
  session.defaultSession.setPermissionRequestHandler((_wc, p, done, d) => done(OK.has(p) && own(d.requestingUrl)));
  session.defaultSession.setPermissionCheckHandler((_wc, p, origin) => OK.has(p) && own(origin));
  files = new Files({ guard: new Guard(() => settings.folders), dataDir: path.join(app.getPath("userData"), "work"), trash: (p) => shell.trashItem(p), approve });
  bridge();
  open();
});
