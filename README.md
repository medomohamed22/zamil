# Zamil (زميل)

Zamil is a personal AI agent that chats in Arabic and English, calls tools on its own (web search, document creation, email drafts, images), and runs on Meta's Muse models.

- Default chat model: `muse-ember-1.1` (cheap and fast, good at tool calls).
- Images: `muse-image-2.0`.
- See `AGENT_PLAN.md` for the review, the roadmap and what is done.

## Run locally

```bash
npm install
cp .env.example .env.local   # optional: a server key; users can also add their own key in Settings
npm run dev
```

Open http://localhost:3000, go to **Settings**, paste your Meta API key and pick a model. Without any key the app runs in a clearly labelled demo mode.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm test` | Unit tests (Vitest) |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generate route types and run `tsc` |

## How it works

```
Browser (ZamilApp / ChatPanel)
   │  POST /api/ai/chat  { messages, apiKey?, model, thinking, webSearch, stream: true }
   ▼
src/app/api/ai/chat/route.ts   validate input → rate limit (server key only) → runAgent
   ▼
src/lib/agent/loop.ts          model streams text / tool calls → tools run in parallel → repeat (max 20 steps)
   ├─ src/lib/meta/client.ts   every HTTP call to Meta: retries, timeouts, SSE, error codes
   ├─ src/lib/agent/context.ts token-budget history trimming
   ├─ src/lib/agent/prompt.ts  system prompt (cache-friendly: static first, date last)
   └─ src/lib/tools/*          the tools the model can call
```

The server streams Server-Sent Events: `delta` (text), `tool` (a step started / finished / failed), `image_pending`, `done` (the full reply) and `error` (with a code such as `invalid_key`).

### Adding a tool

1. Create `src/lib/tools/myTool.ts` exporting a `Tool` (see `src/lib/agent/types.ts`): a `name`, a `description` that says **when** to call it, a JSON Schema for its arguments, and `run(args, ctx)`.
2. Add it to `buildTools()` in `src/lib/tools/index.ts`.
3. Add an icon and label in `src/components/ToolSteps.tsx`.

## API keys

For now each user brings their own Meta API key (Settings → stored only in their browser, sent with each request, never logged). If `META_API_KEY` is set on the server it is used as a fallback and rate-limited per IP. Accounts and server-side key storage come with Supabase later.
