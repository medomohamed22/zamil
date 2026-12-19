import { describe, expect, it } from "vitest";
import { appActionLabel } from "@/lib/client/appActions";
import { appPreview } from "@/lib/server/connectors";

describe("app action names", () => {
  it("turns slugs into short words", () => {
    expect(appActionLabel("GOOGLECALENDAR_CREATE_EVENT", "ar")).toBe("تقويم جوجل · إضافة حدث");
    expect(appActionLabel("GOOGLECALENDAR_CREATE_EVENT", "en")).toBe("Google Calendar · Add event");
    expect(appActionLabel("GMAIL_SEND_EMAIL", "ar")).toBe("Gmail · إرسال إيميل");
    expect(appActionLabel("GMAIL_FETCH_EMAILS", "en")).toBe("Gmail · Read emails");
    expect(appActionLabel("NOTION_SOMETHING_ODD", "en")).toBe("Notion");
    expect(appActionLabel("GOOGLETASKS_INSERT_TASK", "ar")).toBe("مهام جوجل · إضافة مهمة");
    expect(appActionLabel("LINKEDIN_CREATE_POST", "en")).toBe("LinkedIn · Add post");
    expect(appActionLabel("ZOOM_CREATE_MEETING", "ar")).toBe("Zoom · إضافة اجتماع");
  });

  it("previews app calls without raw JSON", () => {
    expect(appPreview("COMPOSIO_MULTI_EXECUTE_TOOL", { tools: [{ tool_slug: "GMAIL_SEND_EMAIL", arguments: { body: "x" } }] })).toBe("GMAIL_SEND_EMAIL");
    expect(appPreview("COMPOSIO_SEARCH_TOOLS", { queries: [{ use_case: "send an email" }] })).toBe("send an email");
    expect(appPreview("COMPOSIO_GET_TOOL_SCHEMAS", { tool_slugs: ["X"] })).toBeUndefined();
  });
});
