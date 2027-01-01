// A stand-in for the website while testing the app in the emulator: made-up data, no accounts, no AI cost.
//   node scripts/mock-server.mjs        (the app reaches it at http://localhost:3999: adb reverse tcp:3999 tcp:3999)
// Its web parts (/embed and what it loads) come from `next start -p 3118` of this repository.
// The words of a message pick the reply: "سجل" → record + deck + page cards, "صفحة" → a mini app, "ايميل" → a draft card, "صورة" or "صورتين" → picture(s) after a wait,
// "جدول" → a table, "خطأ" → an error, "فيديو" → a scene (checked on the phone first), "مشروع" → a code project,
// "مخطط" → a diagram, "بايثون" → Python on the phone, "مونتاج" → an edit of the last attached video, anything else → a normal streamed answer.
import { readFileSync } from "node:fs";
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

const b64 = (x) => Buffer.from(JSON.stringify(x)).toString("base64");
const SCENE = { title: "عرض الجمعة", code: "const config={width:540,height:540,duration:2,fps:15};\nfunction draw(k){k.bg('#0f172a');k.circle(k.cx,k.cy+Math.sin(k.t*4)*60,70,{fill:'#38bdf8'});k.text('زميل',{x:k.cx,y:90,size:54,weight:700,color:'#fff'});}" };
let lastMedia = "";
const studio = (name, job) => ({ name: `${name}.studio`, mime: "application/x-zamil-studio", base64: b64(job), size: 1, spec: '{"id":"scn_0123456789ab"}' });
const L7 = (message, image, search, smart, app) => ({ message, image, code: 5, smart, app, search, deep: 0 });
const PLANS = { items: [{ id: "weekly", days: 7, pi: 26.17 }, { id: "plus", days: 30, pi: 78.86 }, { id: "pro", days: 30, pi: 175.45 }], limits: { free: L7(10, 0, 0, 0, 0), weekly: L7(25, 2, 3, 1, 8), plus: L7(30, 2, 4, 1, 12), pro: L7(50, 4, 6, 3, 25) } };
/** A long answer with every kind of block, to watch scrolling and drawing while it is written. */
const LONG = Array.from({ length: 14 }, (_, i) => `## ${i + 1}. عنوان الجزء\n\nهذه **فقرة طويلة** تشرح الفكرة بالتفصيل مع كلمات إنجليزية مثل API و Dashboard، ثم تكمل الشرح حتى تملأ عدة أسطر على شاشة الهاتف ويصبح الرد طويلًا فعلًا.\n\n- نقطة أولى فيها \`code\` ورابط [موقع](https://example.com)\n- نقطة ثانية أطول قليلًا من الأولى\n- **نقطة ثالثة** مهمة\n${i % 4 === 1 ? "\n| البند | القيمة | ملاحظة |\n|---|---|---|\n| أ | 120 | جيد |\n| ب | 80 | متوسط |\n" : ""}${i % 5 === 2 ? "\n```js\nconst total = items.reduce((a, b) => a + b.price, 0);\nconsole.log(total);\n```\n" : ""}`).join("\n");
/** ZAMIL_HISTORY=80: an account with that many chats. */
const HISTORY = Array.from({ length: Number(process.env.ZAMIL_HISTORY ?? 0) }, (_, i) => ({ id: `h${i}`, title: `محادثة قديمة رقم ${i}`, createdAt: Date.now() - (i + 1) * 9e6, updatedAt: Date.now() - (i + 1) * 9e6, messages: Array.from({ length: 12 }, (_, k) => ({ id: `h${i}m${k}`, role: k % 2 ? "agent" : "user", text: k % 2 ? LONG.slice(0, 2500) : "سؤال قديم", createdAt: 1 })) }));
function reply(text) {
  if (/طويل/.test(text)) return { text: /نص/.test(text) ? LONG.slice(0, 2600) : LONG, steps: [] };
  if (/ايميل/.test(text)) return { text: "تحب أخليه أقصر؟", steps: [{ id: "s1", name: "run_steps", detail: "web_fetch ×3 · weather ×2", status: "done", startedAt: 1, endedAt: 2100 }], draft: { subject: "اعتذار عن الغياب غدًا", body: "حضرة الأستاذ أحمد،\n\nأعتذر عن الحضور غدًا لوجود موعد طبي.\n\nمع خالص التحية،" } };
  if (/فيديو/.test(text)) return { text: "الفيديو جاهز.", steps: [], files: [studio("عرض الجمعة", SCENE)], call: { kind: "studio", job: SCENE, code: "" } };
  if (/مونتاج/.test(text)) return { text: "قصصت أول ثانية.", steps: [], files: [studio("قص", { title: "قص", recipe: { parts: [{ file: lastMedia, from: 0, to: 1 }] } })] };
  if (/بايثون/.test(text)) return { text: "حسبتها على جهازك.", steps: [], call: { kind: "python", code: "print(sum(range(101)))" } };
  if (/مشروع/.test(text)) return { text: "الموقع جاهز.", steps: [], files: [{ name: "موقع.project", mime: "application/x-zamil-project", size: 1, spec: '{"id":"prj_0123456789ab"}', base64: b64({ title: "موقع", files: { "index.html": "<link rel=stylesheet href='a.css'><h1>مطعم زميل</h1>", "a.css": "h1{color:#c2410c}" } }) }] };
  if (/مخطط/.test(text)) return { text: "الخطوات:\n\n```mermaid\nflowchart TD\n  A[طلب] --> B{متاح؟}\n  B -->|نعم| C[شحن]\n  B -->|لا| D[اعتذار]\n```\n\nهذا كل شيء.", steps: [] };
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
    if (!path.startsWith("/api/") || req.method === "GET") {
      const up = await fetch(`http://localhost:3118${req.url}`).catch(() => null);
      if (!up) return json({ error: "no web server" }, 502);
      res.writeHead(up.status, Object.fromEntries([...up.headers].filter(([k]) => !/^(content-encoding|content-length|transfer-encoding|connection)$/.test(k))));
      return res.end(Buffer.from(await up.arrayBuffer()));
    }
    if (path === "/api/ai/client-result") {
      console.log("RESULT", JSON.stringify(q).slice(0, 700));
      return json({ ok: true });
    }
    if (path === "/api/ai/chat") {
      const last = q.messages?.filter((m) => m.role === "user").at(-1)?.content;
      const text = typeof last === "string" ? last : (last ?? []).map((p) => p.text ?? "").join(" ");
      if (/خطأ/.test(text)) return json({ error: "upstream_error" }, 502);
      console.log("CAPS", JSON.stringify(q.caps), "ASKED", text.slice(-400));
      lastMedia = /\[Attached [^\]]*?: "([^"]+)"/.exec(text)?.[1] ?? lastMedia;
      console.log("REFS", JSON.stringify({ files: q.fileRefs, images: q.imageRefs?.length, compact: q.compact, photos: (Array.isArray(last) ? last : []).filter((p) => p.type === "image_url").map((p) => p.original ?? "-") }));
      const { call, ...r } = reply(text);
      r.context = { used: 21_000, limit: 48_000 };
      if (/رتب|tidy/.test(text)) r.summary = { text: "## Working on now\n- بوستر الافتتاح\n## Decisions and wishes\n- بنفسجي وذهبي", upToId: q.messages[0]?.id };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      if (/صورة|صورتين|picture/.test(text)) {
        // ZAMIL_IMAGE_MS: how long the waiting square stays.
        const send = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
        const ids = /صورتين/.test(text) ? ["img_a", "img_b"] : ["img_a"];
        send({ type: "tool", step: { id: "t1", name: "generate_image", status: "running", detail: "A cat on the moon" } });
        for (const id of ids) send({ type: "image_pending", id, width: 1536, height: 1024 });
        await new Promise((s) => setTimeout(s, Number(process.env.ZAMIL_IMAGE_MS ?? 15_000)));
        const url = `data:image/png;base64,${readFileSync(new URL("../assets/icon.png", import.meta.url)).toString("base64")}`;
        r.images = ids.map((id) => ({ id, url, prompt: "test", width: 1536, height: 1024 }));
        // "صورة نسخة": a changed version of the first picture.
        if (/نسخة|version/.test(text)) r.images = [{ id: "img_v2", url: `data:image/png;base64,${readFileSync(new URL("../assets/adaptive-background.png", import.meta.url)).toString("base64")}`, prompt: "test", width: 1024, height: 1024, from: "img_a" }];
        send({ type: "tool", step: { id: "t1", name: "generate_image", status: "done", detail: "A cat on the moon" } });
        for (const image of r.images) send({ type: "image", image });
      }
      if (call) {
        res.write(`data: ${JSON.stringify({ type: "client_tool", id: "tool_test_1", ...call })}\n\n`);
        await new Promise((s) => setTimeout(s, 4_000));
      }
      for (const w of r.text.split(/(?<= )/)) {
        res.write(`data: ${JSON.stringify({ type: "delta", text: w })}\n\n`);
        await new Promise((s) => setTimeout(s, Number(process.env.ZAMIL_WORD_MS ?? 40)));
      }
      return res.end(`data: ${JSON.stringify({ type: "done", reply: r })}\n\n`);
    }
    if (path === "/api/files/upload") return json({ id: "up_0123456789abcdef01234567", url: "http://localhost:3999/api/put" });
    if (path === "/api/pi/plans") return json(PLANS);
    if (path === "/api/space") return json(space[q.do]?.() ?? { ok: true });
    if (path === "/api/pi/me")
      return json({ user: { uid: "test", username: "tester", tier: "pro", plan: "pro", plan_until: "2099-01-01", extra_images: 0 }, used: { message: 12 }, limits: LIMITS, allLimits: { free: LIMITS, weekly: LIMITS, plus: LIMITS, pro: LIMITS }, catalog: [], trialInputChars: 2000, payments: [] });
    if (path === "/api/sync") return json({ chats: q.op === "pull" && !q.since ? HISTORY : [], state: null, now: Date.now() });
    if (path === "/api/studio") return json({ assistants: [], files: [], skills: [], limits: { tasks: true, assistants: 20, files: 100, fileChars: 5e6 }, ok: true });
    if (path === "/api/connectors") return json({ enabled: true, locked: false, apps: [] });
    if (path === "/api/ai/memory") return json({ add: [], update: [], remove: [] });
    return json({ ok: true });
  })
  .listen(3999, "0.0.0.0", () => console.log("mock on 3999"));
