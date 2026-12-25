<div align="center">

<img src="src/web/ui/icon.svg" width="96" alt="Logo Binar" />

# Binar

**Screener pool Meteora DLMM dan DLMM Pro di Solana: siapa yang ada di dalamnya, seberapa besar risikonya, dan layak atau tidak.**

![Bun](https://img.shields.io/badge/Bun-14151a?style=flat-square&logo=bun&logoColor=fbf0df)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Effect](https://img.shields.io/badge/Effect-000000?style=flat-square&logo=effect&logoColor=white)
![React](https://img.shields.io/badge/React-20232a?style=flat-square&logo=react&logoColor=61dafb)
![Solana](https://img.shields.io/badge/Solana-9945ff?style=flat-square&logo=solana&logoColor=white)
![Telegram](https://img.shields.io/badge/Telegram_Bot-26a5e4?style=flat-square&logo=telegram&logoColor=white)

<img src="docs/desktop.webp" alt="Daftar pool DLMM dan DLMM Pro dengan laporan token di desktop" />

<img src="docs/mobile-screening.webp" width="32%" alt="Screening di HP" />
<img src="docs/mobile-laporan.webp" width="32%" alt="Laporan token di HP" />
<img src="docs/mobile-radar.webp" width="32%" alt="Radar di HP" />

</div>

Sebelum membuka LP, kamu perlu tahu pool mana yang menghasilkan dan apa risikonya. Binar menjawabnya dengan data asli dari Meteora dan Solana. Binar hanya membaca data. Private key tidak pernah diminta, dan Binar tidak bisa bertransaksi.

[Fitur](#fitur) · [DLMM Pro](#dlmm-pro) · [Mulai](#mulai) · [Deploy](#deploy-web-ke-vercel) · [Batasan](#yang-perlu-diketahui)

## Fitur

| Fitur | Isinya |
| --- | --- |
| Screening | Skor tiap pool DLMM dan DLMM Pro dari 21 kriteria. Setiap pool dicocokkan dengan akun aslinya di Solana. |
| Laporan token | KOL, smart LP, whale, keamanan kontrak, dan likuiditas per bin. Tempel alamat token atau pool untuk membukanya. |
| Chart pool | Candle market cap atau harga beserta volume, dengan candle 5 menit sampai 24 jam. Candle terbaru diperbarui tiap 5 detik. |
| Radar | Pool yang volumenya melonjak, ramai dibuka LP, atau baru lahir dan langsung ramai. |
| Alert Telegram | Pesan otomatis saat ada pool yang masuk radar. |

Web, terminal, dan bot Telegram memakai data yang sama, dalam bahasa Indonesia dan Inggris. Web mengambil data baru tiap menit, juga saat tab-nya di background.

## DLMM Pro

[DLMM Pro](https://docs.meteora.ag/core-products/dlmm-pro/what-is-dlmm-pro) adalah AMM Meteora yang memakai tick, bukan bin. Pool-nya tampil di daftar yang sama dengan pool DLMM biasa.

| | DLMM | DLMM Pro |
| --- | --- | --- |
| Tanda di web | Tanpa tag | Tag emas "Pro" |
| Jarak harga | Bin step | Tick spacing |
| Skor, risiko, dan chart | Ada | Ada |
| Radar dan alert | Ada | Ada |
| Peta likuiditas dan daftar LP | Ada | Belum ada |

- Pilih "Jenis pool" di filter untuk melihat salah satu jenis saja.
- Sebagian fee di pool Pro masuk ke limit order. Binar mengurangi bagian itu, jadi skor dan hasil LP hanya menghitung fee untuk LP.
- DLMM Pro masih beta tertutup. Membuka posisi di web Meteora perlu wallet yang masuk whitelist.

## Mulai

Butuh [Bun](https://bun.sh) 1.5 atau lebih baru.

```bash
bun install
cp .env.example .env
bun start
```

Web terbuka di http://localhost:4321. Bot Telegram butuh `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID` di `.env`. Tanpa itu, pakai `bun run web`.

| Perintah | Hasil |
| --- | --- |
| `bun start` | Web dan bot Telegram |
| `bun run web` | Web saja |
| `bun run telegram` | Bot Telegram saja |
| `bun run binar screen` | Pool terbaik di terminal |
| `bun run binar token <alamat>` | Laporan satu token |
| `bun run binar radar --watch` | Pantau lonjakan |
| `bun run build` | Build tampilan web ke `dist/` |
| `bun run check` | Cek tipe dan tes |

## Deploy web ke Vercel

Hanya web yang ikut. Bot Telegram dan alert butuh proses yang selalu menyala, jadi jalankan di komputer atau server sendiri.

1. Impor repo ini di Vercel. Pengaturan build sudah ada di `vercel.json`.
2. Isi `SOLANA_RPC_URL` di Environment Variables dengan RPC berkunci.
3. Deploy.

Web ini tidak punya login. Nyalakan Deployment Protection atau batasi request lewat Vercel Firewall, supaya orang lain tidak menghabiskan kuota RPC kamu.

## Yang perlu diketahui

- Hasil LP dihitung dari 24 jam terakhir. Itu bukan ramalan dan bukan saran investasi.
- Label KOL berasal dari Jupiter, jadi KOL yang belum dilabeli tidak muncul. Saldonya dibaca ulang dari Solana.
- Token dengan lebih dari 50 ribu holder butuh RPC berkunci di `SOLANA_RPC_URL`.
- Alert hanya jalan selama bot menyala.
- API data DLMM Pro belum ada di dokumentasi Meteora, jadi bisa berubah tanpa pemberitahuan.

<details>
<summary>Menambah label wallet sendiri</summary>

Buat `data/wallet-labels.json`. `kind` bisa `kol`, `top-trader`, atau `exchange`, dan `twitter` boleh dikosongkan.

```json
[{ "address": "<alamat wallet>", "name": "Nama", "kind": "kol", "twitter": "username", "source": "catatan sendiri" }]
```

</details>

## Lisensi

[MIT](LICENSE)
