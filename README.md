<div align="center">

<img src="docs/tideonix-logo.svg" width="290" alt="Tideonix logo" />

# Tideonix

**Screener for Meteora DLMM pools on Solana. Scores, risks, and who holds the token.**

It only reads data. It never asks for a private key or sends a transaction. Available on web, CLI, and Telegram, in Indonesian and English.

![Bun](https://img.shields.io/badge/Bun-14151a?style=flat-square&logo=bun&logoColor=fbf0df)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232a?style=flat-square&logo=react&logoColor=61dafb)
![Solana](https://img.shields.io/badge/Solana-9945ff?style=flat-square&logo=solana&logoColor=white)
![License MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)

<img src="docs/desktop.webp" alt="Pool list on desktop" width="100%" />

</div>

## Features

- **Pool screening.** Every pool scored on 21 criteria, including LP returns, volume, volatility, and holder concentration. Each pool gets risks and a verdict, checked against the actual Solana accounts.
- **Token report.** KOLs, smart LPs, whales, contract security, liquidity per bin, and a price/volume chart.
- **Live trades.** New swaps from all DEXs within seconds. Tideonix resolves the real trader from the Solana transaction and ranks the token's most profitable wallets.
- **Who entered.** Which KOLs, smart money, and whales traded the token since its first trade.
- **Trade alerts.** Follow up to 20 tokens, filtered by side, value, and wallet group.
- **Radar and watchlist.** Volume spikes and busy new pools. Star up to 50 pools.

## Quick start

Requires [Bun](https://bun.sh) 1.5 or later.

```bash
bun install
cp .env.example .env
bun run web        # web app at http://localhost:4321
```

Set `SOLANA_RPC_URL` to an RPC with an API key in `.env` for faster reads and large holder lists. The Telegram bot is optional. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` only if you need it.

## Usage

| Command | Result |
| --- | --- |
| `bun start` | Web app + Telegram bot |
| `bun run web` | Web app only |
| `bun run dev` | Web app with UI hot reload |
| `bun run telegram` | Telegram bot only |
| `bun run tideonix screen` | Top pools in the terminal |
| `bun run tideonix token <address>` | Report for one token |
| `bun run tideonix radar --watch` | Live radar, refreshed every minute |
| `bun run build` | Build the web UI into `dist/` |
| `bun run check` | Type check + tests |

CLI and bot commands also accept `--json`.

## Configuration

| Variable | Required | Description |
| --- | --- | --- |
| `SOLANA_RPC_URL` | Recommended | Solana RPC with API key. Falls back to the public RPC when empty. |
| `SOLANA_TRANSACTION_RPC_URL` | No | Second RPC for transactions and holder scans; each backs up the other. |
| `TELEGRAM_BOT_TOKEN` | Only for the bot | Your Telegram bot token. |
| `TELEGRAM_CHAT_ID` | Only for the bot | Chat/group/channel to send alerts to. |
| `TIDEONIX_LANGUAGE` | No | `id` or `en` for CLI and Telegram. Web language is picked in the UI. |
| `PORT` / `HOST` | No | Web server address. Defaults to `4321` on `127.0.0.1`. |

## Deploy to Vercel

Vercel runs the web app only; the bot and server-side alerts need an always-on process.

1. Import this repo in Vercel (settings are already in `vercel.json`).
2. Set `SOLANA_RPC_URL` in Environment Variables.
3. Deploy.

> The web app has no login. Enable Deployment Protection or Vercel Firewall so others cannot burn your RPC quota.

## Notes

- LP returns are 24-hour estimates, not forecasts or investment advice.
- Wallet groups, trades, and profit come from Jupiter's undocumented web API and can change without notice. When its WebSocket is down, Tideonix polls every 5 seconds instead.
- Alerts from your own bot stay in your browser; they never pass through Tideonix's server.

<details>
<summary>Add your own wallet labels</summary>

Create `data/wallet-labels.json`. `kind` can be `kol`, `top-trader`, or `exchange`; `twitter` is optional.

```json
[{ "address": "<wallet address>", "name": "Name", "kind": "kol", "twitter": "username", "source": "own notes" }]
```

</details>

## License

[MIT](LICENSE)
