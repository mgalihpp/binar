# Deploying Tideonix to a NAT VPS with Cloudflare Tunnel

This guide explains how to deploy Tideonix on a VPS behind NAT (with no public IP of its own) and serve it through a Cloudflare domain. It reflects the setup that was actually run: the Bun web app as a systemd service and `cloudflared` as an outbound tunnel.

## How it works

```text
Browser
  │  https://tideonix.fun
  ▼
Cloudflare edge (DNS + HTTPS + proxy)
  │  outbound connection opened by cloudflared from the VPS
  ▼
cloudflared (VPS)
  │  http://127.0.0.1:4321
  ▼
Tideonix web (Bun, systemd service `tideonix`)
```

- The VPS needs no inbound port or public IP.
- `cloudflared` opens outbound connections to Cloudflare, so ordinary NAT/outbound access is enough.
- The web app only listens on `127.0.0.1:4321` and is not exposed directly to the internet.
- Domain routing is configured in the Cloudflare dashboard (Public Hostname), not by hand-editing DNS.

## Prerequisites

- A Debian/Ubuntu VPS (this setup uses Debian 11 amd64).
- SSH access to the VPS.
- A domain added to Cloudflare with status **Active**.
- The Tideonix repo can be cloned from the VPS.
- A Cloudflare account for creating the tunnel and Public Hostname.

## 1. Prepare the app on the VPS

In this setup the repo lives at `/root/tideonix`.

```bash
cd /root
git clone https://github.com/mgalihpp/tideonix.git
cd tideonix
```

Make sure Bun is version 1.5 or later:

```bash
bun --version
# if it is older than 1.5:
bun upgrade
```

Copy your `.env` from your local machine (containing the RPC and Telegram credentials) without putting its values in docs or the repo:

```bash
# from your local machine
scp .env root@<VPS_HOST>:/root/tideonix/.env
```

Variables used in this setup:

```env
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...
SOLANA_RPC_URL=...
SOLANA_TRANSACTION_RPC_URL=...
```

`PORT` and `HOST` are optional because they default to `4321` and `127.0.0.1`. `PUBLIC_URL` is also optional; set it to `https://tideonix.fun` if the `Host` header forwarded by the tunnel is not the public domain, so canonical URLs, hreflang links, and `sitemap.xml` use the right origin.

SEO endpoints served by the Bun app:

- `/robots.txt` and `/sitemap.xml` (generated from the current screening pools)
- `/og.webp` (default social preview image)
- `/favicon.ico` and `/icon.svg` (stable favicon paths; Google Search uses the ICO)
- Server-rendered meta and fallback content for `/`, `/radar`, `/watchlist`, and `/token/:address`; English versions use `?lang=en`.

After deploying, check `curl -s https://tideonix.fun/robots.txt` and `curl -s https://tideonix.fun/sitemap.xml`.

Install dependencies:

```bash
cd /root/tideonix
bun install --frozen-lockfile
```

Quick test:

```bash
bun run web
# in another terminal:
curl -I http://127.0.0.1:4321
```

## 2. Create the systemd service (`tideonix`)

To keep the web app running and start it automatically on boot, create `/etc/systemd/system/tideonix.service`:

```ini
[Unit]
Description=Tideonix web (Bun) behind Cloudflare Tunnel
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

Then enable it:

```bash
systemctl daemon-reload
systemctl enable --now tideonix
systemctl status tideonix --no-pager
curl -I http://127.0.0.1:4321
curl -I "http://127.0.0.1:4321/api/screen?limit=1"
```

Bun automatically loads `.env` from `WorkingDirectory`, so no credentials need to be placed in the unit file.

## 3. Install `cloudflared`

Download the official binary for the VPS architecture (Debian 11 amd64):

```bash
curl -fsSL -o /usr/local/bin/cloudflared \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x /usr/local/bin/cloudflared
cloudflared --version
```

Create the tunnel in the dashboard:

1. Open `https://one.dash.cloudflare.com`.
2. Go to **Networks → Tunnels → Create a tunnel**.
3. Choose **Cloudflared** and give it a name (for example `tideonix-vps`).
4. On the **Install and Run** page, select the **64-bit** architecture and copy the token from the command:

   ```bash
   sudo cloudflared service install <TOKEN>
   ```

   This token is secret and grants access to your account/tunnel. Never commit it or put it in documentation.

Run the service installation on the VPS as root (omit `sudo` if you are already root):

```bash
cloudflared service install <TOKEN>
```

This creates `/etc/systemd/system/cloudflared.service` and stores the token in `/etc/cloudflared/token` (mode `600`).

### Adjustments used on this VPS

Two issues appeared during setup and how they were fixed:

1. **The VPS has an IPv6 route but connections to the Cloudflare edge over IPv6 fail.** `cloudflared` tried only IPv6 edge addresses and failed to dial. Force IPv4 with `--edge-ip-version 4` (this flag belongs to the `tunnel` subcommand, so it goes before `run`).
2. **The generated unit used `Type=notify` with `TimeoutStartSec=15`.** Because the initial connection was not ready within 15 seconds, systemd treated startup as failed and killed the process. Switch to `Type=simple` and `Restart=always`.

The `/etc/systemd/system/cloudflared.service` used here:

```ini
[Unit]
Description=Cloudflare Tunnel client
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/cloudflared --no-autoupdate tunnel --edge-ip-version 4 run --token-file /etc/cloudflared/token
Restart=always
RestartSec=5s

[Install]
WantedBy=multi-user.target
```

If the token file is missing or was deleted, write the token from the dashboard to `/etc/cloudflared/token` again with `600` permissions.

Enable the service:

```bash
systemctl daemon-reload
systemctl enable --now cloudflared
systemctl status cloudflared --no-pager
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:20241/ready
```

Healthy logs show `Registered tunnel connection` for several `connIndex` entries, and `/ready` returns `200`.

## 4. Point the domain in the Cloudflare dashboard

On the same tunnel, open **Public Hostname → Add a public hostname**:

| Subdomain | Domain | Service Type | URL |
|---|---|---|---|
| *(empty)* | `tideonix.fun` | HTTP | `localhost:4321` |
| `www` | `tideonix.fun` | HTTP | `localhost:4321` |

Cloudflare automatically creates proxied CNAME records pointing to `<tunnel-id>.cfargotunnel.com`. Do not create a manual A record pointing to the VPS IP, because the VPS is behind NAT.

Wait a few minutes for DNS propagation, then check from the VPS or another machine:

```bash
curl -I https://tideonix.fun
curl -I https://www.tideonix.fun
```

## 5. Updating the app

```bash
cd /root/tideonix
git pull
bun install --frozen-lockfile
systemctl restart tideonix
```

The tunnel does not need to restart when only the app changes.

## Troubleshooting

- **502 Bad Gateway from Cloudflare**: the tunnel is connected, but the web app is down or the port is wrong.

  ```bash
  systemctl status tideonix --no-pager
  journalctl -u tideonix -n 100 --no-pager
  curl -I http://127.0.0.1:4321
  ```

- **Tunnel does not connect / precheck fails because of IPv6**: make sure the unit uses `--edge-ip-version 4` and check the logs:

  ```bash
  journalctl -u cloudflared -n 100 --no-pager
  ```

- **`cloudflared` keeps restarting with `start operation timed out`**: the unit still uses `Type=notify` with a short timeout; switch to `Type=simple` as shown above.

- **Domain does not resolve after being added**: wait for DNS propagation. Check with a public resolver:

  ```bash
  nslookup tideonix.fun 1.1.1.1
  ```

  If the server works (`curl -I https://tideonix.fun` → 200) but the browser still fails, clear the DNS/browser cache (`ipconfig /flushdns` on Windows, or Clear host cache at `chrome://net-internals/#dns`).

- **API is slow or rate-limited**: make sure `SOLANA_RPC_URL` and `SOLANA_TRANSACTION_RPC_URL` use RPC endpoints with API keys, then restart `tideonix`.

## Security

Tideonix has no built-in login. If the domain is public, anyone can use the web app and burn your RPC quota. Enable **Cloudflare Access** at `https://one.dash.cloudflare.com` for `tideonix.fun` and `www`, then create an **Allow** policy for the owner's email with the **One-time PIN** identity provider.
