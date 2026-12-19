---
name: research-report
description: Research a topic on the web from several angles and deliver a sourced answer or report (comparisons, market overviews, "what's the latest on X", buying decisions). Load when one search is not enough.
---

# Research report

## Steps
1. Plan 3–5 searches that cover different angles (definition/overview, latest news, numbers/prices, comparisons, criticism). Use todo_write for the plan if the task is big.
2. Run independent searches in the SAME step (parallel tool calls).
3. If a result points to a key page, read it with web_fetch for details.
4. Cross-check numbers that appear in only one source; say when sources disagree.
5. Write the answer:
   - **Bottom line** first (2–3 lines).
   - Then sections with bullets; a comparison table when comparing options.
   - Cite every factual claim with [n] from the search results.
   - End with "what to watch" or "how to decide" if useful.
6. If the user wants a file, call create_pdf / create_docx with the same structure and a final "Sources" section listing titles and URLs.

## Rules
- Prefer recent and official sources; mention dates of facts that change.
- Never invent a source or a number. If something was not found, say so.
