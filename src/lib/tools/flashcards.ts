/** Study cards with spaced review: what is forgotten comes back soon, what is known comes back later. */
import { randomBytes } from "node:crypto";
import type { Tool } from "@/lib/agent/types";
import { agentDb } from "@/lib/server/pi";

export function flashcardTools(o: { uid: string; max: number }): Tool[] {
  return [
    {
      name: "flashcards_create",
      description:
        "Make study cards from a lesson, file or topic, or add to an existing deck (same name). One fact per card; the question must be answerable without seeing the others; short answers (1-2 lines), in the language of the material. " +
        "Cover the whole material: about 10-25 cards per lesson. The user reviews them in My space: forgotten cards come back soon, known ones later.",
      parameters: {
        type: "object",
        properties: {
          deck: { type: "string", description: "Short name, e.g. كيمياء – الوحدة 2" },
          cards: { type: "array", minItems: 1, maxItems: 60, items: { type: "object", properties: { q: { type: "string" }, a: { type: "string" } }, required: ["q", "a"], additionalProperties: false } },
        },
        required: ["deck", "cards"],
        additionalProperties: false,
      },
      preview: (a) => String(a.deck ?? ""),
      async run(a) {
        const cards = (a.cards as { q: string; a: string }[]).map((c) => ({ q: c.q.trim(), a: c.a.trim() })).filter((c) => c.q && c.a);
        const name = String(a.deck).trim();
        if (!name || !cards.length) throw new Error("Give a deck name and cards.");
        const r = await agentDb<{ ok: boolean; id: string; cards: number; max?: number }>("space", { uid: o.uid, do: "deck_put", id: `dk_${randomBytes(6).toString("hex")}`, name, cards, max: o.max });
        if (!r.ok) throw new Error(`The user's pass keeps up to ${r.max} cards and they are used up. They can delete old decks in My space, or get a bigger pass.`);
        return { text: `Saved ${cards.length} cards in "${name}" (${r.cards} in the deck). A button to start reviewing is shown; don't list the cards.`, space: { kind: "deck", id: r.id, title: name, note: String(r.cards) } };
      },
    },
    {
      name: "flashcards_due",
      description: "The user's cards to review today (or all of them, with how often each was forgotten): to quiz them in the chat or see what they find hard.",
      parameters: { type: "object", properties: { all: { type: "boolean" } }, additionalProperties: false },
      maxResultChars: 8_000,
      async run(a) {
        const cards = await agentDb<{ q: string; a: string; deck: string; lapses: number }[]>("space", { uid: o.uid, do: "cards", all: a.all === true, limit: 60 });
        return { text: cards.length ? JSON.stringify(cards.map((c) => ({ deck: c.deck, q: c.q, a: c.a, forgotten: c.lapses }))) : "Nothing to review today." };
      },
    },
  ];
}
