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
| `PORT` / `HOST` | No | Web server address. Defaults to `4321` on `127.0.0.1`. |

CLI, Telegram, and web language are detected automatically: CLI follows the system locale, Telegram follows the user's Telegram language (overridable with `/language`), and web follows the browser language (overridable with the language switch or `?lang=id|en`).

## Deploy to Vercel

Vercel runs the web app only; the bot and server-side alerts need an always-on process.

1. Import this repo in Vercel (settings are already in `vercel.json`).
2. Set `SOLANA_RPC_URL` in Environment Variables.
3. Deploy.

> The web app has no login. Enable Deployment Protection or Vercel Firewall so others cannot burn your RPC quota.

## Deploy to a VPS with Cloudflare Tunnel

Use this for a VPS behind NAT (no public IP) that only allows outbound connections. The web app binds to `127.0.0.1:4321`, and `cloudflared` connects out to Cloudflare, so no inbound port needs to be opened. Requires Bun 1.5 or later and a domain on Cloudflare.

1. **Clone and install on the VPS:**

   ```bash
   git clone https://github.com/mgalihpp/tideonix.git /root/tideonix
   cd /root/tideonix
   bun install --frozen-lockfile
   ```

   Copy your `.env` with `SOLANA_RPC_URL` (and the optional Telegram variables) to `/root/tideonix/.env`.

2. **Run the web app as a systemd service** (`/etc/systemd/system/tideonix.service`):

   ```ini
   [Unit]
   Description=Tideonix web (Bun)
   After=network-online.target
   Wants=network-online.target

   [Service]
   Type=simple
   WorkingDirectory=/root/tideonix
   ExecStart=/root/.bun/bin/bun run web
   Restart=always
   RestartSec=3
   Environment=NODE_ENV=production

   [Install]
   WantedBy=multi-user.target
   ```

   ```bash
   systemctl daemon-reload
   systemctl enable --now tideonix
   curl -I http://127.0.0.1:4321
   ```

3. **Install `cloudflared` and the tunnel.** Create a Cloudflared tunnel in **Cloudflare Zero Trust → Networks → Tunnels**, copy the install command, and run it on the VPS:

   ```bash
   curl -fsSL -o /usr/local/bin/cloudflared \
     https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
   chmod +x /usr/local/bin/cloudflared
   cloudflared service install <TOKEN>
   ```

   If the VPS fails to reach Cloudflare over IPv6 or the service times out on start, edit `/etc/systemd/system/cloudflared.service` to use `Type=simple` and force IPv4:

   ```ini
   [Service]
   Type=simple
   ExecStart=/usr/local/bin/cloudflared --no-autoupdate tunnel --edge-ip-version 4 run --token-file /etc/cloudflared/token
   Restart=always
   RestartSec=5s
   ```

   ```bash
   systemctl daemon-reload
   systemctl restart cloudflared
   ```

4. **Add public hostnames.** In the tunnel's **Public Hostname** settings, point your domain and `www` to `HTTP` → `localhost:4321`. Cloudflare creates the proxied DNS records automatically.

5. **Verify:**

   ```bash
   systemctl status tideonix cloudflared --no-pager
   curl -I https://your-domain.example
   ```

Full guide, including troubleshooting and updates: [docs/deploy-vps.md](docs/deploy-vps.md).

> The web app has no login. Consider enabling Cloudflare Access in front of the hostnames so others cannot burn your RPC quota.

## Notes

- LP returns are 24-hour estimates, not forecasts or investment advice.
- Wallet groups, trades, and profit come from Jupiter's undocumented web API and can change without notice. When its WebSocket is down, Tideonix polls every 5 seconds instead.
- Alerts from your own bot stay in your browser; they never pass through Tideonix's server.

<details>
<summary>Add your own wallet labels</summary>

Create `data/wallet-labels.json`. `kind` can be `kol`, `top-trader`, or `exchange`; `twitter`, `avatar`, and `emoji` are optional. The web UI shows the X avatar when present, otherwise the emoji.

```json
[{ "address": "<wallet address>", "name": "Name", "kind": "kol", "twitter": "username", "avatar": "https://pbs.twimg.com/profile_images/example_400x400.jpg", "emoji": "🐺", "source": "own notes" }]
```

</details>

## License

[MIT](LICENSE)
