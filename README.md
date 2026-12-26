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

- **Screening.** Every pool is scored on 21 criteria, such as net LP returns, volume, volatility, and the share held by top holders.
- **Token report.** Paste a token or pool address to see KOLs, smart LPs, whales, contract security, and liquidity per bin.
- **Pool chart.** Candles show market cap or price along with volume, on timeframes from 5 minutes to 24 hours. Bollinger Bands (20, 2) and a stochastic (5, 5, 5) are on by default and can be turned off. The latest candle updates every 5 seconds.
- **Trades.** The token report lists the latest swaps across all DEXs and marks KOLs, smart money, whales, and top traders. Each trade shows the price and market cap at that moment. Jupiter records the wallet that pays the network fee as the trader, but that wallet often belongs to an app or relayer such as FOMO. Binar reads the transaction on Solana and shows the wallet that received or gave up the token. New trades arrive over Jupiter's WebSocket, usually within a few seconds, and Binar goes back to checking every 5 seconds when the WebSocket is down or incomplete for a token. A second table ranks the most profitable wallets for the token. Click a wallet here, or in the Holders and LPs tabs, to see its profit and latest trades.
- **Wallet details.** Each wallet shows its total assets and how much of the token it still holds. Click a wallet to see what it bought and sold, its profit on the token, and its latest trades.
- **Trade alerts.** Set an alert on up to 20 tokens. For each token you choose buys or sells, which wallet groups to follow, and the minimum value. The groups are KOL, smart money, whale, and regular traders, meaning everyone else. You also choose where alerts appear, how long they stay, and which sound plays for buys and for sells. The sound can be your own MP3 or WAV file.
- **Radar.** Lists pools with a volume spike, pools where many people are opening LP positions, and new pools that are already busy. Drag a column by its heading to change the order.
- **Watchlist.** Tap the star in a pool report to save the pool, for example one where you have an open position. Saved pools stay in the Watchlist tab even after they drop out of the screening list. You can save up to 50.
- **Right-click menu.** Right-click a pool in Screening, Radar, or Watchlist to open its report or trades, save it, copy its addresses, or open it on another site.
- **Telegram.** The bot sends your trade alerts, even when the web app is closed. It also sends a message when a pool enters the radar, unless the pool is rated as one to avoid.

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
| `bun run telegram` | Telegram bot only |
| `bun run binar screen` | Top pools in the terminal |
| `bun run binar token <address>` | Report for one token |
| `bun run binar radar --watch` | Radar in the terminal, updated every minute |
| `bun run build` | Build the web UI into `dist/` |
| `bun run check` | Type check and tests |

## Deploy the web app to Vercel

Vercel runs only the web app. The Telegram bot and alerts need an always-on process, so run them on your own computer or server. On Vercel, trade alerts are saved in your browser and appear only while the web app is open.

1. Import this repo in Vercel. The build settings are already in `vercel.json`.
2. In Environment Variables, set `SOLANA_RPC_URL` to an RPC URL that includes an API key.
3. Deploy.

The web app has no login. Turn on Deployment Protection or limit requests with Vercel Firewall so that other people can't use up your RPC quota.

## Good to know

- LP returns are estimates based on the last 24 hours of data, not a forecast or investment advice.
- Trades, wallet groups, total assets, and profit come from Jupiter's web API, which is undocumented and can change without notice.
- KOL labels come from Jupiter. KOLs that Jupiter hasn't labeled don't appear unless you add the labels yourself. SOL balances and token holdings are read directly from Solana.
- If `SOLANA_RPC_URL` isn't set, the real traders behind relayed trades are read through PublicNode's free RPC, because Solana's public RPC allows too few transaction reads.
- To read holders of a token with more than 50,000 holders, set `SOLANA_RPC_URL` to an RPC URL that includes an API key.
- Telegram alerts are sent only while the bot is running. Alerts in the browser need the web app open in a tab.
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
