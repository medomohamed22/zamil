/**
 * draft_email — hand the user a ready-to-send email/message draft as a card
 * (subject + body, copy and approve buttons) instead of prose in the reply.
 */

import type { Tool } from "@/lib/agent/types";

export const draftEmailTool: Tool = {
  name: "draft_email",
  description: "Show a ready-to-send email or message as a card the user can copy. Call it whenever they ask you to write, draft or reply to one, in the language the recipient expects. For WhatsApp, SMS and personal messages: no subject, short and natural, like a person writes in a chat. Don't repeat the draft in your reply.",
  parameters: {
    type: "object",
    properties: {
      to: { type: "string", description: "Recipient name or address, if known." },
      subject: { type: "string", description: "Subject line; only for emails and formal letters." },
      body: { type: "string", description: "Full body of the email or message." },
    },
    required: ["body"],
    additionalProperties: false,
  },
  preview: (args) => (typeof args.subject === "string" ? args.subject : typeof args.body === "string" ? args.body.slice(0, 60) : undefined),
  async run(args) {
    const subject = typeof args.subject === "string" ? args.subject.trim().slice(0, 300) : "";
    const body = typeof args.body === "string" ? args.body.trim().slice(0, 20_000) : "";
    const to = typeof args.to === "string" && args.to.trim() ? args.to.trim().slice(0, 200) : undefined;
    if (!body) throw new Error("draft_email needs a body.");
    return {
      text: "The draft is shown to the user as a card.",
      draft: { subject, body, ...(to ? { to } : {}) },
    };
  },
};
