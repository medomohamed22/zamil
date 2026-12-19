---
name: translate-anything
description: Translate text, photos (menus, signs, documents, screenshots) and voice notes between Arabic and other languages, naturally. Load for any translation request or when the user sends a photo with foreign text.
---

# Translate anything

## Text
- Translate meaning, not word for word. Keep names, numbers, units and brands.
- Default target: Arabic if the source is foreign; English if the source is Arabic — unless the user says otherwise.
- Match the register (casual stays casual; legal stays formal). For Arabic output use MSA unless the user writes in dialect.
- Ambiguous words: pick the most likely sense; add a short note only when it changes the meaning.

## Photos (menus, signs, labels, screenshots, documents)
- Read all visible text first. Keep the layout: one line per item, the original next to the translation when useful (menus: "Grilled salmon — سلمون مشوي — 120").
- Menus: add a 3–6 word explanation for unfamiliar dishes.
- Medicine labels: translate dose and warnings exactly; recommend confirming with a pharmacist.
- Say which parts were unreadable; never invent text.

## Voice notes
The user's speech arrives as text from the microphone. Translate it, and if they want to reply, write the reply in the other language plus a simple transliteration for pronunciation (e.g. "Thank you — ثانك يو").

## Long documents
Offer the translation as a Word file (create_docx) when longer than ~1 page.
