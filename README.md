# Zamil (زميل): an AI teammate on Pi Network

Zamil is an AI assistant app for Pioneers. It chats in Arabic and English, writes and translates, searches the web with sources, designs pictures and motion graphics, makes and edits real PDF, Word, Excel and PowerPoint files, sets reminders, and can work with the user's own apps if they choose to connect them.

[![Watch the Zamil demo video](docs/demo.jpg)](https://youtu.be/Z5GQ6V6grNg)

- **Demo video (2:24):** https://youtu.be/Z5GQ6V6grNg
- **Open it:** https://zamil-two.vercel.app in the Pi Browser
- **Sign in:** with a Pi account only (Pi SDK in the Pi Browser, Pi Sign-in elsewhere)
- **Pay:** in Pi only, from the Pi Wallet, on the Pi Mainnet
- [Privacy Policy](https://zamil-two.vercel.app/privacy) · [Terms of Service](https://zamil-two.vercel.app/terms)

## How it uses Pi

| Pi feature | In Zamil |
|---|---|
| Authentication | `Pi.authenticate`; the access token is checked on our server with `GET /v2/me` before anything is trusted |
| Payments (user to app) | A quote locks the Pi price for 10 minutes; the server checks the owner, amount and quote, approves, completes with the transaction id, and only then grants the pass |
| Incomplete payments | Found at sign-in and finished or cancelled |
| Notifications | Payment confirmed, and a reminder before a pass ends |
| Mainnet and Testnet | Separate hosts and keys; a Testnet session never unlocks the Mainnet app |

The code is in `src/lib/client/pi.ts`, `src/lib/server/pi.ts`, `src/lib/server/piPayments.ts` and `src/app/api/pi/`.

## Connected apps are optional

Gmail, Google Calendar, Drive, Notion and the other connectors are off by default. Zamil works without them; a user connects one only by choosing it in Settings → Apps, can disconnect it at any time, and approves every action that sends, changes or deletes something. Connecting opens that service's own sign-in page once; signing in to Zamil itself is always with Pi.

## Built with

Next.js (App Router), React, TypeScript, Tailwind CSS, Supabase and Vercel.

```bash
npm install
cp .env.example .env.local   # every setting is explained there
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm test` | Tests |
| `npm run lint` | ESLint |

A message goes from the browser to `src/app/api/ai/chat/route.ts`, which runs the agent loop in `src/lib/agent/loop.ts`: the model answers or calls tools (`src/lib/tools/`), the results go back to it, and the reply streams to the screen.

## Safety

- Sign-in, prices, limits and payments are decided on the server.
- Anything that sends, changes or deletes in a connected app waits for the user's approval.
- Zamil never asks for a wallet passphrase and warns about messages that do.

## License

Zamil's code is open source under the [PiOS License](LICENSE): you may use, change and share it to build applications for the Pi Network. Read the license for the exact terms.

- Libraries and fonts by others keep their own licenses: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- The license covers the code, not the running service, its data or its keys. Set up your own Pi app, database and AI provider keys (`.env.example`).

Zamil is an independent app. It is not made, operated or endorsed by the Pi Core Team. Pi, Pi Network and the Pi logo are trademarks of the Pi Community Company.
