<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Owner's standing preferences

- Supabase (project of this app): the owner has approved changes in advance. Do not stop to ask in chat; make the change, check it, and report what was changed. Choose additive, reversible statements (new migration files in `supabase/migrations`, `create or replace`, updates limited by a `where`) over destructive ones, so no confirmation is needed.
- This covers only this app's own objects (`zamil_*` tables and functions, `zamil-*` buckets) and test data. Never touch other apps in the same project. Deleting or changing real users' data in bulk still needs an explicit request.
- If the platform itself shows a confirmation for a statement, it is the owner's to answer; do not try to get around it.
