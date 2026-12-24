// A stand-in for the website while testing the app in the emulator: made-up data, no accounts, no AI cost.
//   node scripts/mock-server.mjs        (the app reaches it at http://10.0.2.2:3999)
// The words of a message pick the reply: "سجل" → record + deck + page cards, "صفحة" → a mini app,
// "جدول" → a table, "خطأ" → an error, anything else → a normal streamed answer.
import http from "node:http";

const today = new Date().toISOString().slice(0, 10);
const LIMITS = { message: 200, image: 20, search: 30, deep: 5, expert: 20 };
const space = {
  summary: () => ({
    site: "https://zamil-two.vercel.app",
    lists: [{ name: "مصروفات", n: 3, last: today, fields: ["البند", "المبلغ"] }],
    decks: [{ id: "dk_1", name: "كيمياء – الوحدة 2", cards: 12, due: 2 }],
    pages: [{ id: "abcdefghij", title: "حاسبة أقساط", views: 14, hidden: false, at: today }],
  }),
  rec_rows: () => [
    { id: 3, at: today, data: { البند: "بنزين", المبلغ: 1500 } },
    { id: 2, at: "2026-11-05", data: { البند: "أكل", المبلغ: 90 } },
  ],
  cards: () => [
    { id: 1, q: "ما هو العدد الذري؟", a: "عدد البروتونات في نواة الذرة", deck: "كيمياء – الوحدة 2" },
    { id: 2, q: "ما رمز الصوديوم؟", a: "Na", deck: "كيمياء – الوحدة 2" },
  ],
  publish: () => ({ id: "abcdefghij", url: "https://zamil-two.vercel.app/p/abcdefghij" }),
};

function reply(text) {
  if (/سج/.test(text))
    return {
      text: "سجّلت لك 150 جنيه بنزين، وجهّزت البطاقات والصفحة.",
      steps: [{ id: "s1", name: "record_add", status: "done", startedAt: 1, endedAt: 900 }],
      space: [
        { kind: "records", id: "مصروفات", title: "مصروفات", note: "بنزين · 150" },
        { kind: "deck", id: "dk_1", title: "كيمياء – الوحدة 2", note: "12" },
        { kind: "page", id: "abcdefghij", title: "حاسبة أقساط", url: "https://zamil-two.vercel.app/p/abcdefghij" },
      ],
    };
  if (/صفحة/.test(text))
    return { text: "الحاسبة جاهزة.", steps: [], files: [{ name: "حاسبة.html", mime: "text/html", base64: Buffer.from("<h1>حاسبة</h1>").toString("base64"), size: 20, spec: JSON.stringify({ tool: "edit_mini_app", args: { id: "app_0a1b2c" } }) }] };
  if (/جدول/.test(text)) return { text: "| الشهر | المبيعات | الربح |\n|---|---|---|\n| يناير | 1,200 | 300 |\n| فبراير | 1,850 | 420 |\n\n- بند أول\n- **بند مهم**\n\n```js\nconst x = 1;\n```", steps: [] };
  return { text: "أهلًا بك! أنا زميل، أقدر أكتب وأبحث وأعمل ملفات. This is a mixed Arabic و English line.", steps: [], suggestions: ["اعملي جدول", "سجّل 150 بنزين"] };
}

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const path = new URL(req.url, "http://x").pathname;
    let q = {};
    try {
      q = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    } catch {}
    console.log(req.method, path, JSON.stringify(q).slice(0, 160));
    const json = (x, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(x));
    };
    if (path === "/api/ai/chat") {
      const last = q.messages?.filter((m) => m.role === "user").at(-1)?.content;
      const text = typeof last === "string" ? last : (last ?? []).map((p) => p.text ?? "").join(" ");
      if (/خطأ/.test(text)) return json({ error: "upstream_error" }, 502);
      const r = reply(text);
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const w of r.text.split(/(?<= )/)) {
        res.write(`data: ${JSON.stringify({ type: "delta", text: w })}\n\n`);
        await new Promise((s) => setTimeout(s, 40));
      }
      return res.end(`data: ${JSON.stringify({ type: "done", reply: r })}\n\n`);
    }
    if (path === "/api/space") return json(space[q.do]?.() ?? { ok: true });
    if (path === "/api/pi/me")
      return json({ user: { uid: "test", username: "tester", tier: "pro", plan: "pro", plan_until: "2099-01-01", extra_images: 0 }, used: { message: 12 }, limits: LIMITS, allLimits: { free: LIMITS, weekly: LIMITS, plus: LIMITS, pro: LIMITS }, catalog: [], trialInputChars: 2000, payments: [] });
    if (path === "/api/sync") return json({ chats: [], state: null, now: Date.now() });
    if (path === "/api/studio") return json({ assistants: [], files: [], skills: [], limits: { tasks: true, assistants: 20, files: 100, fileChars: 5e6 }, ok: true });
    if (path === "/api/connectors") return json({ enabled: true, locked: false, apps: [] });
    if (path === "/api/ai/memory") return json({ add: [], update: [], remove: [] });
    return json({ ok: true });
  })
  .listen(3999, "0.0.0.0", () => console.log("mock on 3999"));
