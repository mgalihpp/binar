# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Tideonix is a read-only screener for Meteora DLMM pools on Solana. One codebase serves a web app, a CLI, and a Telegram bot, in Indonesian and English.

## Commands

Requires Bun 1.5 or later. There is no linter; `check` is the gate.

```bash
bun run check                              # tsc --noEmit, then all unit tests
bun test test/unit/sort.test.ts            # one test file
bun test test/unit -t "urutan naik"        # tests whose name matches (names are in Indonesian)
bun run dev                                # web on :4321 with UI hot reload; restart after server code changes
bun run web                                # web without hot reload
bun start                                  # web and Telegram bot; needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID
bun run tideonix screen                       # CLI; also: token <address>, radar --watch; each accepts --json
bun run build                              # web UI into dist/
bun run telegram:check                     # sends real sample messages to the chat in .env
```

## Architecture

### Server side (Effect 4)

`src/app/Tideonix.ts` is the central service. It combines three sources, `Meteora`, `SolanaRpc`, and `Labels`, and holds every server-side cache with its TTL. The CLI (`src/main.ts`), the web API, and the Telegram bot all call this service. Failed lookups are not cached.

- `src/domain/` holds the pure logic: criteria and scores, risks, verdicts, radar signals, trade ownership. Pool data from Meteora is checked against the actual Solana accounts (`verifyPool`) before a pool gets its verdict.
- `src/http.ts` (`requestJson`) is the only HTTP exit for Effect code. It handles timeouts, retries, and schema decoding. It deliberately drops the original error, because that contains the full URL and RPC and Telegram URLs contain keys. Never put a URL in `SourceError.words`.
- A report part that can fail on its own is a `Section<A>` (`ok` or `unavailable` with a reason), so one failed source doesn't fail the whole report.
- `src/solana/Rpc.ts` spreads calls over `SOLANA_RPC_URL` and `SOLANA_TRANSACTION_RPC_URL`. Transactions and holder scans prefer the second one, and each is the fallback for the other.

### Web API runs in two places

`src/web/api.ts` holds the handlers shared by the local Bun server (`src/web/server.ts`) and the Vercel functions (`api/**/*.ts`, through `src/web/vercel.ts`).

- A new endpoint needs the handler in `api.ts`, a route in `server.ts`, and a file in `api/`.
- A new page URL needs a route in `server.ts`, a rewrite in `vercel.json`, and handling in `useRoute` (`src/web/ui/data.ts`).
- On Vercel, successful responses are cached by the CDN for 45 seconds unless `toResponse` says otherwise. Mark incomplete answers with `isComplete` so they aren't cached.
- `/api/alerts` exists only on the local server, because Vercel has no persistent files. There, alert rules stay in the browser. Locally they are in `.data/trade-alerts.json`, which is also how the web and bot processes share them.

### Trades and wallets come from Jupiter, without Effect

`src/wallets/jupiter*.ts` and `walletTotals.ts` use plain promises and `AbortSignal` because they run in the browser as well as in the Telegram bot. The browser calls Jupiter directly, not through Tideonix's API. The same goes for `src/alerts/tradeWatcher.ts`, which both the web UI and the bot use.

- Jupiter's API is undocumented and blocks by IP when requests come too fast. Send every REST request through `getJson` with the right `Priority`; the limits in `jupiterPace.ts` were measured.
- New trades arrive over WebSocket (`jupiterStream.ts`). It is checked against REST, and polling takes over when it is down or incomplete.
- Jupiter often lists the app that paid the fee as the trader. The real owner is read from the Solana transaction, through `/api/traders` in the browser and `Tideonix.traders` in the bot (the `FindTraders` parameter). A trade whose owner isn't confirmed gets no wallet group.

### Presentation

- The CLI and Telegram render the same `Document` (`src/report/Document.ts`), built by `*Document.ts` and rendered by `terminal.ts` or `telegramHtml.ts`. Add report content to the document, not to a renderer.
- The React UI (`src/web/ui/`) has its own components but shares `src/domain/` and the formatting and labels in `src/report/`. It has no router or state library: `data.ts` has the routing and fetching hooks (`useRoute`, `useRemote`, `usePoll`), and settings live in `localStorage` under `tideonix.*` keys.
- `src/web/ui/` must not import server-only modules such as `src/app/` or `src/solana/`, except as types.

## Conventions

- Every user-facing text needs both languages. Use `words(id, en)` for text that is stored or sent, shown later with `tell(...)`. Use `say(id, en)` at display time, never in a module-level constant, or it won't follow a language change.
- Code comments, test names, and commit messages are in Indonesian. Identifiers are in English. The README is in English.
- Imports include the `.ts` or `.tsx` extension.
- Tests replace `SolanaRpc`, `Meteora`, and `Labels` with fakes through `Tideonix.layerWithoutSources` (see `test/unit/screen.test.ts`). `test/fixtures/` holds recorded mainnet data for tests only.
