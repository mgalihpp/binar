<div align="center">

<img src="src/web/ui/icon.svg" width="96" alt="Logo Binar" />

# Binar

**Screener pool Meteora DLMM di Solana. Binar menilai hasil LP dan risiko tiap pool, lalu menunjukkan siapa saja yang memegang tokennya.**

![Bun](https://img.shields.io/badge/Bun-14151a?style=flat-square&logo=bun&logoColor=fbf0df)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Effect](https://img.shields.io/badge/Effect-000000?style=flat-square&logo=effect&logoColor=white)
![React](https://img.shields.io/badge/React-20232a?style=flat-square&logo=react&logoColor=61dafb)
![Solana](https://img.shields.io/badge/Solana-9945ff?style=flat-square&logo=solana&logoColor=white)
![Telegram](https://img.shields.io/badge/Telegram_Bot-26a5e4?style=flat-square&logo=telegram&logoColor=white)

<img src="docs/desktop.webp" alt="Daftar pool dan laporan token di desktop" />

<img src="docs/mobile-screening.webp" width="32%" alt="Screening di HP" />
<img src="docs/mobile-laporan.webp" width="32%" alt="Laporan token di HP" />
<img src="docs/mobile-radar.webp" width="32%" alt="Radar di HP" />

</div>

## Overview

Binar membantu kamu memilih pool Meteora DLMM sebelum membuka posisi LP. Tiap pool mendapat skor, daftar risiko, dan verdict. Data pool berasal dari Meteora, lalu dicocokkan dengan akun aslinya di Solana.

Kamu bisa memakai Binar lewat web, terminal, atau bot Telegram, dalam bahasa Indonesia atau Inggris.

Binar hanya membaca data. Aplikasi ini tidak meminta private key dan tidak mengirim transaksi.

## Fitur

- **Screening.** Setiap pool mendapat skor dari 21 kriteria, misalnya hasil bersih LP, volume, volatilitas, dan porsi holder teratas.
- **Laporan token.** Tempel alamat token atau pool untuk melihat KOL, smart LP, whale, keamanan kontrak, dan likuiditas per bin.
- **Chart pool.** Candle menampilkan market cap atau harga beserta volume, dengan timeframe 5 menit sampai 24 jam. Candle terbaru diperbarui tiap 5 detik.
- **Radar.** Daftar ini berisi pool yang volumenya melonjak, pool yang mendadak banyak dibuka LP, dan pool baru yang langsung ramai.
- **Alert Telegram.** Bot mengirim pesan saat ada pool yang masuk radar, kecuali pool yang dinilai sebaiknya dihindari.

Web mengambil data baru tiap menit, juga saat tab-nya di background.

## Mulai

Butuh [Bun](https://bun.sh) 1.5 atau lebih baru.

```bash
bun install
cp .env.example .env
bun start
```

`bun start` menjalankan web di http://localhost:4321 dan bot Telegram. Sebelum menjalankannya, isi `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID` di `.env`. Kalau tidak butuh bot, pakai `bun run web`.

| Perintah | Hasil |
| --- | --- |
| `bun start` | Web dan bot Telegram |
| `bun run web` | Web saja |
| `bun run telegram` | Bot Telegram saja |
| `bun run binar screen` | Pool terbaik di terminal |
| `bun run binar token <alamat>` | Laporan satu token |
| `bun run binar radar --watch` | Radar di terminal, diperbarui tiap menit |
| `bun run build` | Build tampilan web ke `dist/` |
| `bun run check` | Cek tipe dan tes |

## Deploy web ke Vercel

Vercel hanya menjalankan web. Bot Telegram dan alert butuh proses yang selalu menyala, jadi jalankan di komputer atau server sendiri.

1. Impor repo ini di Vercel. Pengaturan build sudah ada di `vercel.json`.
2. Isi `SOLANA_RPC_URL` di Environment Variables dengan RPC berkunci.
3. Deploy.

Web ini tidak punya login. Nyalakan Deployment Protection atau batasi request lewat Vercel Firewall, supaya orang lain tidak menghabiskan kuota RPC kamu.

## Yang perlu diketahui

- Hasil LP adalah perkiraan dari data 24 jam terakhir, bukan ramalan atau saran investasi.
- Label KOL berasal dari Jupiter. KOL yang belum dilabeli Jupiter tidak muncul, kecuali kamu menambahkan labelnya sendiri. Saldo wallet dibaca langsung dari Solana.
- Untuk membaca holder token yang punya lebih dari 50 ribu holder, isi `SOLANA_RPC_URL` dengan RPC berkunci.
- Alert hanya terkirim selama bot menyala.

<details>
<summary>Menambah label wallet sendiri</summary>

Buat `data/wallet-labels.json`. `kind` bisa `kol`, `top-trader`, atau `exchange`, dan `twitter` boleh dikosongkan.

```json
[{ "address": "<alamat wallet>", "name": "Nama", "kind": "kol", "twitter": "username", "source": "catatan sendiri" }]
```

</details>

## Lisensi

[MIT](LICENSE)
