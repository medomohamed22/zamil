// The computer's side of scripts/webview-shim.js. Phone: adb reverse tcp:3998 tcp:3998
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const WebSocketServer = require("ws").Server;

const browser = await chromium.launch();
const context = await browser.newContext({ deviceScaleFactor: 1 }); // One storage for all, like the app's web views.
new WebSocketServer({ port: 3998, maxPayload: 64 << 20 }).on("connection", (s) => {
  let page;
  let last = "";
  let size = [0, 0];
  let line = Promise.resolve();
  const send = (m) => s.readyState === 1 && s.send(JSON.stringify(m));
  const step = async (m) => {
    if (m.open) {
      page = await context.newPage();
      page.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
      page.on("crash", () => send({ gone: true }));
      await page.exposeFunction("__post", (post) => send({ post }));
      await page.addInitScript(() => (window.ReactNativeWebView = { postMessage: (x) => window.__post(x) }));
      await page.goto(m.open);
    } else if (m.js) await page.evaluate(m.js);
    else if (m.size) {
      size = m.size;
      await page.setViewportSize({ width: Math.max(1, Math.round(size[0])), height: Math.max(1, Math.round(size[1])) });
    } else if (m.tap) await page.mouse.click(...m.tap);
  };
  s.on("message", (d) => (line = line.then(() => step(JSON.parse(d))).catch((e) => console.log("ERR", e.message.slice(0, 200)))));
  const timer = setInterval(async () => {
    if (!page || size[0] < 10) return;
    const b = await page.screenshot({ type: "jpeg", quality: 60 }).catch(() => null);
    const uri = b && `data:image/jpeg;base64,${b.toString("base64")}`;
    if (uri && uri !== last) send({ shot: (last = uri) });
  }, 1500);
  s.on("close", () => (clearInterval(timer), page?.close().catch(() => {})));
});
console.log("web views on 3998");
