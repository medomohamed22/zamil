---
name: arabic-documents
description: Professional Arabic or bilingual PDF/Word: reports, letters, CVs, contracts. Before create_pdf/create_docx in Arabic. Not for Excel, slides or a small edit of a file already made.
---

# Arabic documents

## Structure
- Title: short and specific ("تقرير مبيعات الربع الثالث 2026", not "تقرير").
- Open with a 2–3 line summary section (`الملخص`) that answers the main question.
- 3–6 sections, each with a clear heading. Prefer bullets for lists of facts, paragraphs for reasoning.
- Put numbers that compare things into a `table` (headers + rows), not into prose.
- End with `الخطوات التالية` or `التوصيات` when the document asks for a decision.

## Language
- Modern Standard Arabic, simple sentences. Avoid literal translations of English idioms.
- Keep product names, code, file names and brand names in their original script (React, API, iPhone).
- Use Arabic punctuation (، ؛ ؟) in Arabic text.
- Numbers: Western digits (0–9) are fine and render reliably; keep one style throughout.
- Dates: "19 ديسمبر 2026".

## Letters and official documents
- Formal opening: `السيد/ة ... المحترم/ة،` then `تحية طيبة وبعد،`.
- One purpose per letter; state it in the first paragraph.
- Closing: `وتفضلوا بقبول فائق الاحترام،` then name and role.

## CVs
- Sections in this order: personal info, summary (3 lines), experience (newest first, bullets starting with a verb and a result), education, skills, languages.

## Before calling the tool
- Write the FULL content — never placeholders like "[أضف هنا]" unless the user must fill in personal data, and then say so.
- create_pdf for read-only sharing; create_docx when the user will edit it.
