# Zamil Skills Plan — Vercel-compatible tools from Nod (2026-12-05)

Source: Nod research (n8n-io/nod) — 16-item prioritized list. Only tools that run
correctly in the browser or a Vercel serverless function are included. Anything
needing a persistent server, a real Chromium, or code execution is deferred.

## Group 1 — Foundation + first skills (IN PROGRESS, v7)
- Skills engine: SKILL.md-style registry + OpenAI-style function-calling loop
  in the chat route (max 5 tool iterations), model-visible skill catalog.
- web_search skill (live, via Meta Responses API search + sources).
- Document creation: create_pdf / create_docx / create_xlsx / create_pptx
  (pdf-lib, docx, exceljs, pptxgenjs) with in-chat Download button.
- Arabic PDF is the hard case (pdf-lib does not shape Arabic) — must be tested
  with Arabic content and fixed with a reshaper or reported honestly.
- Needs a live Meta key in Settings to run (demo mode explains this).

## Group 2 — File reading & memory
- Upload + read PDF/DOCX/XLSX (pdf.js/pdf-lib, mammoth, exceljs), summarize.
- CSV/XLSX analysis (tables, totals, charts as data).
- Memory (Neon Postgres) + learned skills; visual reply cards.

## Group 3 — Google apps (needs user OAuth setup)
- Gmail: triage + drafts. Google Calendar: read/create events.
- Google Drive/Sheets: read/write sheets, list files.

## Group 4 — Later
- Schedules/routines (Vercel Cron + Postgres), writing in the user's voice,
  personal finance from email/CSV, travel via official APIs,
  unified app layer (Composio/MCP).
- DEFERRED (does not run on Vercel serverless): interactive Chromium browsing,
  sign_in/pay flows, code execution sandbox, video download (yt-dlp/ffmpeg).
