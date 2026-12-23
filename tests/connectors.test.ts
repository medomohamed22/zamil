import { describe, expect, it } from "vitest";
import { APP_WORDS, composioUserId, CONNECTOR_TOOLKITS, connectorsEnabled } from "@/lib/server/connectors";
import { tierLimits } from "@/lib/server/pi";

describe("connected apps", () => {
  it("preloads the apps tools only for app-related messages", () => {
    expect(APP_WORDS.test("لخصلي آخر الإيميلات في الجيميل")).toBe(true);
    expect(APP_WORDS.test("ايه مواعيدي بكرة في الكالندر؟")).toBe(true);
    expect(APP_WORDS.test("Summarise my unread emails")).toBe(true);
    expect(APP_WORDS.test("اكتبلي قصيدة عن البحر")).toBe(false);
    expect(APP_WORDS.test("ضيف مهمة أكلم أحمد بكرة")).toBe(true);
    expect(APP_WORDS.test("لخصلي فيديو اليوتيوب ده")).toBe(true);
    expect(APP_WORDS.test("Post this on LinkedIn")).toBe(true);
    expect(APP_WORDS.test("شوف اخر ميل جالي كدة")).toBe(true);
    expect(APP_WORDS.test("افتح الميل")).toBe(true);
    expect(APP_WORDS.test("اعمل شعار جميل")).toBe(false);
    expect(APP_WORDS.test("يا زميل ازيك")).toBe(false);
  });

  it("uses a stable per-user id and a fixed app list", () => {
    expect(composioUserId("abc")).toBe("pi_abc");
    expect(CONNECTOR_TOOLKITS).toContain("gmail");
  });

  it("keeps apps for paid plans, with a daily allowance", () => {
    const l = tierLimits();
    expect(l.free.app).toBe(0);
    expect(l.weekly.app).toBeGreaterThan(0);
    expect(l.pro.app).toBeGreaterThan(l.weekly.app);
  });

  it("is off without a Composio key", () => {
    const prev = process.env.COMPOSIO_API_KEY;
    delete process.env.COMPOSIO_API_KEY;
    expect(connectorsEnabled()).toBe(false);
    if (prev !== undefined) process.env.COMPOSIO_API_KEY = prev;
  });
});

describe("composioApiKey", () => {
  it("cleans common paste mistakes", async () => {
    const { composioApiKey } = await import("@/lib/server/connectors");
    expect(composioApiKey("ak_abc123")).toBe("ak_abc123");
    expect(composioApiKey("COMPOSIO_API_KEY=ak_abc123")).toBe("ak_abc123");
    expect(composioApiKey(' export COMPOSIO_API_KEY="ak_abc123" ')).toBe("ak_abc123");
    expect(composioApiKey("COMPOSIO_API_KEY: 'ak_abc123'")).toBe("ak_abc123");
    expect(composioApiKey(undefined)).toBe("");
  });
});

describe("approval cards", () => {
  it("shows the readable parts of a multi-execute call", async () => {
    const { approvalCard } = await import("@/lib/server/connectors");
    const card = approvalCard("ap_1", "Approve GMAIL_SEND_EMAIL?", {
      tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: "a@b.com", subject: "Hi", body: "Hello there", user_id: "me" } }],
    });
    expect(card.status).toBe("pending");
    expect(card.actions).toEqual(["Gmail · send email"]);
    expect(card.details).toEqual([
      { label: "To", value: "a@b.com" },
      { label: "Subject", value: "Hi" },
      { label: "Message", value: "Hello there" },
    ]);
  });
});

describe("Arabic emails", () => {
  it("sends an Arabic Gmail body as right-to-left HTML", async () => {
    const { rtlEmailArgs } = await import("@/lib/server/connectors");
    const out = rtlEmailArgs({
      tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: "a@b.com", subject: "أهلاً", body: "أهلاً، أنا Zamil <المساعد>\n\nمع التحية" } }],
    }) as { tools: { arguments: { body: string; is_html: boolean } }[] };
    const a = out.tools[0].arguments;
    expect(a.is_html).toBe(true);
    expect(a.body).toContain('dir="rtl"');
    expect(a.body).toContain("&lt;المساعد&gt;");
    expect(a.body.match(/<p /g)).toHaveLength(2);
  });

  it("leaves English emails and other tools alone", async () => {
    const { rtlEmailArgs } = await import("@/lib/server/connectors");
    const en = { tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: { body: "Hello there" } }] };
    expect(rtlEmailArgs(en)).toEqual(en);
    const other = { tools: [{ tool_slug: "SLACK_SEND_MESSAGE", arguments: { body: "أهلاً" } }] };
    expect(rtlEmailArgs(other)).toEqual(other);
  });
});

describe("failureReasons", () => {
  it("collects nested action errors", async () => {
    const { failureReasons } = await import("@/lib/server/connectors");
    expect(failureReasons({ results: [{ error: "Forbidden: captions" }, { response: { message: "video not found" } }] })).toEqual([
      "Forbidden: captions",
      "video not found",
    ]);
  });
});

describe("routers ignore look-alike words", () => {
  it("does not load extras, apps or image tools for common words", async () => {
    const { routeGroups, assessDifficulty } = await import("@/lib/tools");
    expect(routeGroups("اكتب قصة قصيرة", false)).not.toContain("image_editing");
    expect(routeGroups("ايه أكبر دولة", false)).not.toContain("image_editing");
    expect(routeGroups("كبر الصورة شوية", true)).toContain("image_editing");
    expect(routeGroups("الصورة دي جميلة", false)).not.toContain("extras");
    expect(routeGroups("write a paragraph", false)).not.toContain("extras");
    expect(routeGroups("أخبرني عن نفسك", false)).not.toContain("live_info");
    expect(routeGroups('<document name="a.txt">a pdf report</document> لخص', false)).not.toContain("files");
    expect(APP_WORDS.test("how to prevent errors")).toBe(false);
    expect(APP_WORDS.test("ده موضوع مهمة جدا")).toBe(false);
    expect(assessDifficulty(`<document name="x">${"a".repeat(5000)}</document> لخص`, { docChars: 5000 })).not.toBe("hard");
    expect(assessDifficulty("help me improve this")).not.toBe("hard");
  });
});

describe("app tools", () => {
  const def = (name: string) => ({ type: "function" as const, function: { name, description: name, parameters: { type: "object" } } });
  it("opens the Composio session only when a tool runs, once, and retries after a failure", async () => {
    const { appTools } = await import("@/lib/server/connectors");
    let opened = 0;
    let counted = 0;
    const session = { execute: async (slug: string) => ({ resultType: "completed", data: { slug }, logId: "l" }) };
    const tools = appTools(
      [def("COMPOSIO_SEARCH_TOOLS"), def("COMPOSIO_MULTI_EXECUTE_TOOL")],
      async () => {
        opened += 1;
        if (opened === 1) throw new Error("down");
        return session as never;
      },
      async () => void (counted += 1),
      "u1",
    );
    expect(opened).toBe(0);
    await expect(tools[0].run({}, {} as never)).rejects.toThrow("down");
    expect((await tools[0].run({}, {} as never)).text).toContain("COMPOSIO_SEARCH_TOOLS");
    await tools[1].run({}, {} as never);
    expect(opened).toBe(2);
    expect(counted).toBe(1);
  });
});
