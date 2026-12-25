---
name: research-report
description: Sourced answers from several angles: comparisons, market overviews, buying decisions. Not for one fact, a price or the news: just search.
---

# Research report

## Steps
1. Plan the angles (overview, numbers/prices, comparison, criticism).
2. ONE web_search call with up to 3 queries that cover them. There is no second call in the same message, so choose them well.
3. Read the 1-3 most useful pages with web_fetch, together in one step.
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
