<div align="center">

<img src="src/web/ui/icon.svg" width="96" alt="Binar logo" />

# Binar

**A screener for Meteora DLMM pools on Solana. Binar rates each pool's LP returns and risks, then shows who holds its token.**

![Bun](https://img.shields.io/badge/Bun-14151a?style=flat-square&logo=bun&logoColor=fbf0df)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Effect](https://img.shields.io/badge/Effect-000000?style=flat-square&logo=effect&logoColor=white)
![React](https://img.shields.io/badge/React-20232a?style=flat-square&logo=react&logoColor=61dafb)
![Solana](https://img.shields.io/badge/Solana-9945ff?style=flat-square&logo=solana&logoColor=white)
![Telegram](https://img.shields.io/badge/Telegram_Bot-26a5e4?style=flat-square&logo=telegram&logoColor=white)

<img src="docs/desktop.webp" alt="Pool list on desktop" />

<img src="docs/mobile-token.webp" width="32%" alt="Token report on mobile" />
<img src="docs/mobile-watchlist.webp" width="32%" alt="Watchlist on mobile" />

</div>

## Overview

Use Binar to check a Meteora DLMM pool before you open an LP position. It gives each pool a score, a list of risks, and a verdict. The pool data comes from Meteora, and Binar checks it against the actual accounts on Solana.

Binar runs on the web, in the terminal, and as a Telegram bot, in Indonesian or English. It only reads data. It never asks for your private key or sends transactions.

## Features

- **Screening.** Scores every pool on 21 criteria, such as net LP returns, volume, volatility, and the share held by top holders.
- **Token report.** Paste a token or pool address to see KOLs, smart LPs, whales, contract security, and liquidity per bin.
- **Pool chart.** Shows market cap or price with volume, on 5-minute to 24-hour candles. Bollinger Bands and a stochastic are on by default.
- **Trades.** Shows new swaps from all DEXs within a few seconds, with the price and market cap at that moment. Binar reads each transaction on Solana to find the real trader, because Jupiter often lists the app that paid the fee. A second table ranks the token's most profitable wallets.
- **Who has entered.** Lists the KOLs, smart money, and whales that have traded a token since its first trade, with when they entered, what they bought and sold, and what they still hold. On busy tokens it reads the oldest and newest trades first, then fills in the middle. Trades under $100 aren't counted.
- **Wallet details.** Click a wallet to see its total assets, how much of the token it still holds, its profit, and its latest trades.
- **Trade alerts.** Follow up to 20 tokens. For each one, choose buys or sells, a minimum value, and which wallets to watch: KOLs, smart money, whales, or everyone else. You can use your own alert sounds.
- **Radar.** Lists pools with a volume spike, pools where many people are opening LP positions, and new pools that are already busy.
- **Watchlist.** Star up to 50 pools to keep them in one tab, even after they drop out of the screening list.
- **Right-click menu.** Right-click a pool to open its report or trades, save it, copy its addresses, or open it on another site.
- **Telegram push.** Connect your own Telegram bot from the alert menu on the web, and your trade alerts are sent to your chat, group, or channel. You don't need to run a server.
- **Telegram bot.** Run Binar's bot on your own server. The bot sends your trade alerts even when the web app is closed. It also tells you when a pool enters the radar, unless Binar rates it as one to avoid.

The web app fetches new pool data every minute, even when its tab is in the background. Press `/` or `Ctrl+K` to search for a token or pool.

Wallets are sized by their total assets.

| Size | Total assets |
| --- | --- |
| 🐚 Shell | Under $1K |
| 🐟 Fish | $1K or more |
| 🐬 Dolphin | $10K or more |
| 🐋 Whale | $50K or more |

The "Whale" label, filter, and alert use the same $50K limit. Jupiter's own whale label is used only when the total can't be read. To find a group, Binar checks the owners of the last 240 trades instead of relying on Jupiter's labels alone. "Large holders" is a separate count: wallets that hold at least 1% of a token's supply or $100K of it.

## Getting started

You need [Bun](https://bun.sh) 1.5 or later.

```bash
bun install
cp .env.example .env
bun start
```

`bun start` runs the web app at http://localhost:4321 and the Telegram bot. Before you run it, set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env`. If you don't need the bot, use `bun run web`.

| Command | Result |
| --- | --- |
| `bun start` | Web app and Telegram bot |
| `bun run web` | Web app only |
| `bun run dev` | Web app with hot reload for the UI; restart it after server code changes |
| `bun run telegram` | Telegram bot only |
| `bun run binar screen` | Top pools in the terminal |
| `bun run binar token <address>` | Report for one token |
| `bun run binar radar --watch` | Radar in the terminal, updated every minute |
| `bun run build` | Build the web UI into `dist/` |
| `bun run check` | Type check and tests |

## Deploy the web app to Vercel

Vercel runs only the web app. The Telegram bot and alerts need an always-on process, so run them on your own computer or server. On Vercel, trade alerts are saved in your browser and appear only while the web app is open. To get them on Telegram, connect your own bot from the alert menu.

1. Import this repo in Vercel. The build settings are already in `vercel.json`.
2. In Environment Variables, set `SOLANA_RPC_URL` to an RPC URL that includes an API key. To split the load, set `SOLANA_TRANSACTION_RPC_URL` to a second one. It reads transactions and holder lists, and each covers for the other when it fails.
3. Deploy.

The web app has no login. Turn on Deployment Protection or limit requests with Vercel Firewall so that other people can't use up your RPC quota.

## Good to know

- LP returns are estimates based on the last 24 hours of data, not a forecast or investment advice.
- Trades, wallet groups, total assets, and profit come from Jupiter's web API, which is undocumented and can change without notice.
- New trades arrive over Jupiter's WebSocket. When it is down or incomplete for a token, Binar checks every 5 seconds instead.
- KOL labels come from Jupiter. KOLs that Jupiter hasn't labeled don't appear unless you add the labels yourself. SOL balances and token holdings are read directly from Solana.
- If `SOLANA_RPC_URL` isn't set, the real traders behind relayed trades are read through PublicNode's free RPC, because Solana's public RPC allows too few transaction reads.
- To read holders of a token with more than 50,000 holders, set `SOLANA_RPC_URL` to an RPC URL that includes an API key.
- Alerts from the server's Telegram bot are sent only while the bot is running. Alerts in the browser, and the ones it sends to your own bot, need the web app open in a tab.
- Your own bot's token is stored only in your browser. The browser sends it straight to Telegram, not to Binar's server.
- Trade alerts are saved in `.data/trade-alerts.json`. Sound and position settings, and your watchlist, are saved in each browser.

<details>
<summary>Add your own wallet labels</summary>

Create `data/wallet-labels.json`. `kind` can be `kol`, `top-trader`, or `exchange`, and `twitter` is optional.

```json
[{ "address": "<wallet address>", "name": "Name", "kind": "kol", "twitter": "username", "source": "own notes" }]
```

</details>

## License

[MIT](LICENSE)
