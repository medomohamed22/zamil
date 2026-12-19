/**
 * draft_email — hand the user a ready-to-send email/message draft as a card
 * (subject + body, copy and approve buttons) instead of prose in the reply.
 */

import type { Tool } from "@/lib/agent/types";

export const draftEmailTool: Tool = {
  name: "draft_email",
  description:
    "Show the user a ready-to-send email or message draft as a card they can copy. " +
    "Call this whenever the user asks you to write, draft or reply to an email or message. " +
    "Write the draft in the language the recipient expects (usually the user's language). " +
    "Do not repeat the full draft in your reply — one short line is enough. " +
    'Example: {"to": "أ. أحمد", "subject": "طلب إجازة يوم الأحد", "body": "أستاذ أحمد،\\nتحية طيبة، أرجو الموافقة على إجازة يوم الأحد…"}.',
  parameters: {
    type: "object",
    properties: {
      to: { type: "string", description: "Recipient name or address, if known." },
      subject: { type: "string", description: "Subject line." },
      body: { type: "string", description: "Full body of the email or message." },
    },
    required: ["subject", "body"],
    additionalProperties: false,
  },
  preview: (args) => (typeof args.subject === "string" ? args.subject : undefined),
  async run(args) {
    const subject = typeof args.subject === "string" ? args.subject.trim().slice(0, 300) : "";
    const body = typeof args.body === "string" ? args.body.trim().slice(0, 20_000) : "";
    const to = typeof args.to === "string" && args.to.trim() ? args.to.trim().slice(0, 200) : undefined;
    if (!body) throw new Error("draft_email needs a body.");
    return {
      text: "The draft is shown to the user as a card.",
      draft: { subject: subject || "(no subject)", body, ...(to ? { to } : {}) },
    };
  },
};
