import type { Language } from "../domain/Words.ts"
import type { RadarResult } from "../domain/Radar.ts"
import type { ScreenResult, TokenReport } from "../domain/Report.ts"
import type { PoolAssessment, Verdict } from "../domain/Assessment.ts"
import { percent, price, usd } from "../report/format.ts"
import { tokenVerdict, VERDICTS } from "../report/summary.ts"

/** Teks meta selalu lolos dari nama token yang dikirim pihak luar. */
const HTML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}

export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? "")

const clean = (value: string): string => value.replace(/\s+/g, " ").trim()

/** Memotong teks panjang tanpa memutus di tengah kata bila bisa. */
export const clip = (value: string, max: number): string => {
  const text = clean(value)
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(" ")
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

export const pick = (lang: Language, id: string, en: string): string => (lang === "id" ? id : en)

const localizedPath = (path: string, lang: Language): string => (lang === "en" ? `${path}${path.includes("?") ? "&" : "?"}lang=en` : path)

const absolute = (origin: string, path: string): string => `${origin}${path === "/" ? "/" : path}`

export interface HeadMeta {
  readonly title: string
  readonly description: string
  readonly canonical: string
  readonly lang: Language
  readonly robots?: string
  readonly alternates?: { readonly id: string; readonly en: string }
  readonly image?: string
  readonly imageAlt?: string
  readonly type?: string
  readonly jsonLd?: ReadonlyArray<unknown>
}

const safeJson = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")

/** Blok head lengkap; server menggantikan penanda di index.html dengan ini. */
export const headHtml = (meta: HeadMeta): string => {
  const image = meta.image ?? ""
  const lines = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    `<meta name="robots" content="${escapeHtml(meta.robots ?? "index,follow")}" />`,
    `<link rel="canonical" href="${escapeHtml(meta.canonical)}" />`,
    ...(meta.alternates === undefined
      ? []
      : [
        `<link rel="alternate" hreflang="id" href="${escapeHtml(meta.alternates.id)}" />`,
        `<link rel="alternate" hreflang="en" href="${escapeHtml(meta.alternates.en)}" />`,
        `<link rel="alternate" hreflang="x-default" href="${escapeHtml(meta.alternates.id)}" />`
      ]),
    `<meta property="og:site_name" content="Tideonix" />`,
    `<meta property="og:type" content="${escapeHtml(meta.type ?? "website")}" />`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(meta.canonical)}" />`,
    `<meta property="og:locale" content="${meta.lang === "id" ? "id_ID" : "en_US"}" />`,
    `<meta property="og:locale:alternate" content="${meta.lang === "id" ? "en_US" : "id_ID"}" />`,
    ...(image === ""
      ? []
      : [
        `<meta property="og:image" content="${escapeHtml(image)}" />`,
        `<meta property="og:image:alt" content="${escapeHtml(meta.imageAlt ?? meta.title)}" />`,
        `<meta property="og:image:width" content="1440" />`,
        `<meta property="og:image:height" content="900" />`
      ]),
    `<meta name="twitter:card" content="${image === "" ? "summary" : "summary_large_image"}" />`,
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`,
    ...(image === "" ? [] : [`<meta name="twitter:image" content="${escapeHtml(image)}" />`]),
    ...(meta.jsonLd ?? []).map((item) => `<script type="application/ld+json">${safeJson(item)}</script>`)
  ]
  return lines.join("\n    ")
}

const verdictText = (verdict: Verdict, lang: Language): string => VERDICTS[verdict].label[lang]

const poolLine = (assessment: PoolAssessment, lang: Language, origin: string): string => {
  const { pool, verdict, score } = assessment
  const href = `${origin}/token/${encodeURIComponent(pool.address)}`
  const name = pool.kind === "dlmm" ? pool.name : `${pool.name} (Pro)`
  const summary = pick(
    lang,
    `${verdictText(verdict, lang)} · skor ${score.toFixed(0)} · TVL ${usd(pool.tvl)} · volume 24j ${usd(pool.day.volume)}`,
    `${verdictText(verdict, lang)} · score ${score.toFixed(0)} · TVL ${usd(pool.tvl)} · 24h volume ${usd(pool.day.volume)}`
  )
  return `<li><a href="${escapeHtml(href)}">${escapeHtml(name)}</a> <span class="muted">${escapeHtml(summary)}</span></li>`
}

const siteJsonLd = (origin: string, lang: Language): Record<string, unknown> => ({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Tideonix",
  url: `${origin}/`,
  description: pick(
    lang,
    "Screener pool Meteora DLMM di Solana dengan verifikasi akun on-chain.",
    "Meteora DLMM pool screener on Solana with on-chain account verification."
  ),
  inLanguage: ["id", "en"]
})

export interface RouteContent {
  readonly meta: HeadMeta
  readonly fallback: string
  readonly status?: number
}

const HOME_PATH = "/"
const RADAR_PATH = "/radar"
const WATCHLIST_PATH = "/watchlist"

export const homeCopy = (lang: Language): { readonly title: string; readonly description: string } => ({
  title: pick(
    lang,
    "Tideonix — Screener Pool Meteora DLMM & Radar Token Solana",
    "Tideonix — Meteora DLMM Pool Screener & Solana Token Radar"
  ),
  description: pick(
    lang,
    "Screening pool Meteora DLMM di Solana: verdict, skor, TVL, volume, risiko, dan verifikasi akun on-chain. Pantau radar token baru dan lonjakan LP secara real time.",
    "Screen Meteora DLMM pools on Solana: verdicts, scores, TVL, volume, risks, and on-chain account verification. Track new tokens and LP surges in real time."
  )
})

export const radarCopy = (lang: Language): { readonly title: string; readonly description: string } => ({
  title: pick(lang, "Radar Pool Meteora — Lonjakan Volume & LP | Tideonix", "Meteora Pool Radar — Volume & LP Spikes | Tideonix"),
  description: pick(
    lang,
    "Pool Meteora DLMM yang volume atau jumlah LP-nya sedang melonjak. Lihat sinyal volume, LP rush, dan pool baru beserta skor dan risikonya.",
    "Meteora DLMM pools with a spike in volume or liquidity providers. See volume spikes, LP rushes, and new pools with their scores and risks."
  )
})

export const watchlistCopy = (lang: Language): { readonly title: string; readonly description: string } => ({
  title: pick(lang, "Watchlist — Tideonix", "Watchlist — Tideonix"),
  description: pick(lang, "Daftar token dan pool Meteora yang kamu pantau di Tideonix.", "Meteora tokens and pools you follow in Tideonix.")
})

export const homePage = ({ lang, origin, screen }: { readonly lang: Language; readonly origin: string; readonly screen: ScreenResult | null }): RouteContent => {
  const { description, title } = homeCopy(lang)
  const canonical = absolute(origin, localizedPath(HOME_PATH, lang))
  const shown = screen?.pools.slice(0, 12) ?? []
  const jsonLd: Array<Record<string, unknown>> = [
    siteJsonLd(origin, lang),
    ...(shown.length === 0
      ? []
      : [{
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: pick(lang, "Pool Meteora DLMM teratas", "Top Meteora DLMM pools"),
        numberOfItems: shown.length,
        itemListElement: shown.map((assessment, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: `${origin}/token/${encodeURIComponent(assessment.pool.address)}`,
          name: assessment.pool.name
        }))
      }])
  ]
  const fallback = [
    `<article class="seo-fallback">`,
    `<p class="seo-kicker">Tideonix · Solana · Meteora DLMM</p>`,
    `<h1>${escapeHtml(pick(lang, "Screener Pool Meteora DLMM", "Meteora DLMM Pool Screener"))}</h1>`,
    `<p>${escapeHtml(pick(lang, "Pool DLMM terbaik saat ini, dicek ke akun aslinya di Solana. Skor, verdict, risiko, dan hasil LP dalam satu layar.", "The best DLMM pools right now, checked against their real Solana accounts. Scores, verdicts, risks, and LP returns in one screen."))}</p>`,
    ...(shown.length === 0
      ? []
      : [
        `<h2>${escapeHtml(pick(lang, "Pool teratas saat ini", "Top pools right now"))}</h2>`,
        `<ul>${shown.map((assessment) => poolLine(assessment, lang, origin)).join("")}</ul>`
      ]),
    `<nav><a href="${escapeHtml(absolute(origin, RADAR_PATH))}">${escapeHtml(pick(lang, "Radar pool", "Pool radar"))}</a> · <a href="${escapeHtml(absolute(origin, "/token/So11111111111111111111111111111111111111112"))}">SOL</a></nav>`,
    `</article>`
  ].join("")
  return {
    meta: {
      title,
      description,
      canonical,
      lang,
      alternates: { id: absolute(origin, HOME_PATH), en: absolute(origin, localizedPath(HOME_PATH, "en")) },
      image: `${origin}/og.webp`,
      imageAlt: "Tideonix — Meteora DLMM pool screener",
      jsonLd
    },
    fallback
  }
}

export const radarPage = ({ lang, origin, radar }: { readonly lang: Language; readonly origin: string; readonly radar: RadarResult | null }): RouteContent => {
  const { description, title } = radarCopy(lang)
  const canonical = absolute(origin, localizedPath(RADAR_PATH, lang))
  const hits = radar?.hits.slice(0, 12) ?? []
  const fallback = [
    `<article class="seo-fallback">`,
    `<p class="seo-kicker">Tideonix · Radar</p>`,
    `<h1>${escapeHtml(pick(lang, "Radar Pool Meteora", "Meteora Pool Radar"))}</h1>`,
    `<p>${escapeHtml(description)}</p>`,
    ...(hits.length === 0
      ? []
      : [
        `<h2>${escapeHtml(pick(lang, "Sinyal aktif", "Active signals"))}</h2>`,
        `<ul>${hits.map(({ assessment }) => poolLine(assessment, lang, origin)).join("")}</ul>`
      ]),
    `<nav><a href="${escapeHtml(absolute(origin, "/"))}">${escapeHtml(pick(lang, "Screening", "Screening"))}</a></nav>`,
    `</article>`
  ].join("")
  return {
    meta: {
      title,
      description,
      canonical,
      lang,
      alternates: { id: absolute(origin, RADAR_PATH), en: absolute(origin, localizedPath(RADAR_PATH, "en")) },
      image: `${origin}/og.webp`,
      imageAlt: "Tideonix — Meteora pool radar",
      jsonLd: [siteJsonLd(origin, lang)]
    },
    fallback
  }
}

export const watchlistPage = ({ lang, origin }: { readonly lang: Language; readonly origin: string }): RouteContent => {
  const { description, title } = watchlistCopy(lang)
  return {
    meta: {
      title,
      description,
      canonical: absolute(origin, localizedPath(WATCHLIST_PATH, lang)),
      lang,
      robots: "noindex,follow",
      jsonLd: [siteJsonLd(origin, lang)]
    },
    fallback: `<article class="seo-fallback"><p class="seo-kicker">Tideonix</p><h1>Watchlist</h1><p>${escapeHtml(pick(lang, "Watchlist tersimpan di browser ini dan hanya terlihat olehmu.", "Your watchlist is stored in this browser and visible only to you."))}</p></article>`
  }
}

const tokenName = (address: string, report: TokenReport | null): { readonly symbol: string; readonly name: string; readonly display: string } => {
  const symbol = clip(report?.token?.symbol ?? report?.focus?.pool.base.symbol ?? "Token", 24) || "Token"
  const name = clip(report?.token?.name ?? report?.focus?.pool.base.name ?? symbol, 48) || symbol
  const display = name.toLowerCase() === symbol.toLowerCase() ? symbol : `${symbol} (${name})`
  return { symbol, name, display: display || `${address.slice(0, 4)}…${address.slice(-4)}` }
}

const riskMessages = (report: TokenReport, lang: Language): ReadonlyArray<string> => {
  const risks = [
    ...report.mintRisks,
    ...(report.focus?.risks ?? [])
  ]
  return [...new Set(risks.map((risk) => risk.message[lang]))]
}

export const tokenPath = (address: string): string => `/token/${encodeURIComponent(address)}`

export const tokenPage = ({
  address,
  lang,
  origin,
  report
}: {
  readonly address: string
  readonly lang: Language
  readonly origin: string
  readonly report: TokenReport | null
}): RouteContent => {
  const canonical = absolute(origin, localizedPath(tokenPath(address), lang))
  const alternates = {
    id: absolute(origin, tokenPath(address)),
    en: absolute(origin, localizedPath(tokenPath(address), "en"))
  }
  const short = `${address.slice(0, 4)}…${address.slice(-4)}`

  if (report === null || report.token === null && report.focus === null) {
    const title = pick(lang, `${short} — Laporan Token Solana | Tideonix`, `${short} — Solana Token Report | Tideonix`)
    const description = pick(
      lang,
      `Laporan token ${address} di Solana: cek harga, pool Meteora DLMM, risiko mint, holder, dan likuiditas on-chain.`,
      `Token report for ${address} on Solana: check price, Meteora DLMM pools, mint risks, holders, and on-chain liquidity.`
    )
    const fallback = [
      `<article class="seo-fallback">`,
      `<p class="seo-kicker">Tideonix · Laporan Token</p>`,
      `<h1>${escapeHtml(short)}</h1>`,
      `<p>${escapeHtml(description)}</p>`,
      `<p><a href="${escapeHtml(absolute(origin, "/"))}">${escapeHtml(pick(lang, "Kembali ke screening", "Back to screening"))}</a></p>`,
      `</article>`
    ].join("")
    return {
      meta: {
        title,
        description,
        canonical,
        lang,
        alternates,
        image: `${origin}/og.webp`,
        jsonLd: [siteJsonLd(origin, lang)]
      },
      fallback
    }
  }

  const { symbol, display } = tokenName(address, report)
  const mint = report.mint
  const token = report.token
  const focus = report.focus
  const pool = focus?.pool ?? null
  const verdict = tokenVerdict(report)
  const verdictLabel = verdict === null ? pick(lang, "Belum ada verdict", "No verdict yet") : verdictText(verdict, lang)
  const score = focus === null ? null : Math.round(focus.score)
  const priceText = token !== null && token.priceUsd > 0 ? `$${price(token.priceUsd)}` : pick(lang, "tidak tersedia", "unavailable")

  const title = clip(
    pick(
      lang,
      `${display} — Harga, Pool Meteora & Analisis | Tideonix`,
      `${display} — Price, Meteora Pools & Analysis | Tideonix`
    ),
    70
  )

  const facts = [
    pick(lang, `verdict ${verdictLabel}`, `${verdictLabel} verdict`),
    ...(score === null ? [] : [pick(lang, `skor ${score}/100`, `score ${score}/100`)]),
    pick(lang, `harga ${priceText}`, `price ${priceText}`),
    ...(pool === null
      ? [pick(lang, "belum ada pool Meteora DLMM aktif", "no active Meteora DLMM pool yet")]
      : [
        pick(lang, `TVL ${usd(pool.tvl)}`, `TVL ${usd(pool.tvl)}`),
        pick(lang, `volume 24 jam ${usd(pool.day.volume)}`, `24h volume ${usd(pool.day.volume)}`),
        pick(lang, `fee/TVL ${percent(pool.day.feeTvlPct)}`, `fee/TVL ${percent(pool.day.feeTvlPct)}`)
      ])
  ]
  const description = clip(
    pick(
      lang,
      `Analisis token ${display} di Meteora DLMM: ${facts.join(", ")}. Cek risiko, holder, dan likuiditas on-chain Solana.`,
      `Report for ${display} on Meteora DLMM: ${facts.join(", ")}. Check Solana on-chain risks, holders, and liquidity.`
    ),
    160
  )

  const risks = riskMessages(report, lang)
  const shownPools = report.pools.slice(0, 5)
  const fallback = [
    `<article class="seo-fallback">`,
    `<p class="seo-kicker">${escapeHtml(pick(lang, "Tideonix · Laporan Token Solana", "Tideonix · Solana Token Report"))}</p>`,
    `<h1>${escapeHtml(display)}</h1>`,
    `<p>${escapeHtml(description)}</p>`,
    `<dl class="seo-facts">`,
    `<div><dt>${escapeHtml(pick(lang, "Verdict", "Verdict"))}</dt><dd>${escapeHtml(verdictLabel)}</dd></div>`,
    ...(score === null ? [] : [`<div><dt>${escapeHtml(pick(lang, "Skor", "Score"))}</dt><dd>${score}/100</dd></div>`]),
    `<div><dt>${escapeHtml(pick(lang, "Harga", "Price"))}</dt><dd>${escapeHtml(priceText)}</dd></div>`,
    ...(token === null
      ? []
      : [
        `<div><dt>${escapeHtml(pick(lang, "Market cap", "Market cap"))}</dt><dd>${escapeHtml(usd(token.marketCap))}</dd></div>`,
        `<div><dt>${escapeHtml(pick(lang, "Holder", "Holders"))}</dt><dd>${token.holders.toLocaleString("en-US")}</dd></div>`
      ]),
    ...(pool === null
      ? []
      : [
        `<div><dt>TVL</dt><dd>${escapeHtml(usd(pool.tvl))}</dd></div>`,
        `<div><dt>${escapeHtml(pick(lang, "Volume 24 jam", "24h volume"))}</dt><dd>${escapeHtml(usd(pool.day.volume))}</dd></div>`,
        `<div><dt>Fee/TVL</dt><dd>${escapeHtml(percent(pool.day.feeTvlPct))}</dd></div>`
      ]),
    `</dl>`,
    ...(risks.length === 0
      ? []
      : [
        `<h2>${escapeHtml(pick(lang, "Risiko", "Risks"))}</h2>`,
        `<ul>${risks.slice(0, 5).map((message) => `<li>${escapeHtml(message)}</li>`).join("")}</ul>`
      ]),
    ...(shownPools.length === 0
      ? []
      : [
        `<h2>${escapeHtml(pick(lang, "Pool Meteora", "Meteora pools"))}</h2>`,
        `<ul>${shownPools.map((assessment) => poolLine(assessment, lang, origin)).join("")}</ul>`
      ]),
    `<p class="muted">${escapeHtml(pick(lang, "Mint", "Mint"))}: ${escapeHtml(mint)}</p>`,
    `<nav><a href="${escapeHtml(absolute(origin, "/"))}">${escapeHtml(pick(lang, "Screening", "Screening"))}</a> · <a href="${escapeHtml(absolute(origin, RADAR_PATH))}">${escapeHtml(pick(lang, "Radar", "Radar"))}</a></nav>`,
    `</article>`
  ].join("")

  const jsonLd: Array<Record<string, unknown>> = [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: title,
      description,
      url: canonical,
      inLanguage: lang,
      isPartOf: siteJsonLd(origin, lang),
      about: {
        "@type": "Thing",
        name: display,
        identifier: mint,
        url: canonical
      }
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Tideonix", item: `${origin}/` },
        { "@type": "ListItem", position: 2, name: symbol, item: canonical }
      ]
    }
  ]

  return {
    meta: {
      title,
      description,
      canonical,
      lang,
      alternates,
      image: `${origin}/og.webp`,
      imageAlt: `${display} — Tideonix`,
      jsonLd
    },
    fallback
  }
}

/** Judul dan deskripsi yang sama dipakai server (meta awal) dan browser (navigasi SPA). */
export const tokenCopy = ({
  address,
  lang,
  report
}: {
  readonly address: string
  readonly lang: Language
  readonly report: TokenReport | null
}): { readonly title: string; readonly description: string } => {
  const short = `${address.slice(0, 4)}…${address.slice(-4)}`
  if (report === null || report.token === null && report.focus === null) {
    return {
      title: pick(lang, `${short} — Laporan Token Solana | Tideonix`, `${short} — Solana Token Report | Tideonix`),
      description: pick(
        lang,
        `Laporan token ${address} di Solana: cek harga, pool Meteora DLMM, risiko mint, holder, dan likuiditas on-chain.`,
        `Token report for ${address} on Solana: check price, Meteora DLMM pools, mint risks, holders, and on-chain liquidity.`
      )
    }
  }
  const { display } = tokenName(address, report)
  const token = report.token
  const focus = report.focus
  const pool = focus?.pool ?? null
  const verdict = tokenVerdict(report)
  const verdictLabel = verdict === null ? pick(lang, "Belum ada verdict", "No verdict yet") : verdictText(verdict, lang)
  const score = focus === null ? null : Math.round(focus.score)
  const priceText = token !== null && token.priceUsd > 0 ? `$${price(token.priceUsd)}` : pick(lang, "tidak tersedia", "unavailable")
  const facts = [
    pick(lang, `verdict ${verdictLabel}`, `${verdictLabel} verdict`),
    ...(score === null ? [] : [pick(lang, `skor ${score}/100`, `score ${score}/100`)]),
    pick(lang, `harga ${priceText}`, `price ${priceText}`),
    ...(pool === null
      ? [pick(lang, "belum ada pool Meteora DLMM aktif", "no active Meteora DLMM pool yet")]
      : [
        pick(lang, `TVL ${usd(pool.tvl)}`, `TVL ${usd(pool.tvl)}`),
        pick(lang, `volume 24 jam ${usd(pool.day.volume)}`, `24h volume ${usd(pool.day.volume)}`),
        pick(lang, `fee/TVL ${percent(pool.day.feeTvlPct)}`, `fee/TVL ${percent(pool.day.feeTvlPct)}`)
      ])
  ]
  return {
    title: clip(
      pick(lang, `${display} — Harga, Pool Meteora & Analisis | Tideonix`, `${display} — Price, Meteora Pools & Analysis | Tideonix`),
      70
    ),
    description: clip(
      pick(
        lang,
        `Analisis token ${display} di Meteora DLMM: ${facts.join(", ")}. Cek risiko, holder, dan likuiditas on-chain Solana.`,
        `Report for ${display} on Meteora DLMM: ${facts.join(", ")}. Check Solana on-chain risks, holders, and liquidity.`
      ),
      160
    )
  }
}

export const invalidTokenPage = ({ address, lang, origin }: { readonly address: string; readonly lang: Language; readonly origin: string }): RouteContent => {
  const short = address.slice(0, 24)
  const title = pick(lang, "Token tidak ditemukan | Tideonix", "Token not found | Tideonix")
  const description = pick(lang, `Alamat token "${short}" tidak valid. Tempel alamat token atau pool Solana yang lengkap.`, `The token address "${short}" is invalid. Paste a complete Solana token or pool address.`)
  return {
    status: 404,
    meta: {
      title,
      description,
      canonical: absolute(origin, localizedPath(tokenPath(address), lang)),
      lang,
      robots: "noindex,follow",
      jsonLd: [siteJsonLd(origin, lang)]
    },
    fallback: `<article class="seo-fallback"><p class="seo-kicker">Tideonix</p><h1>${escapeHtml(pick(lang, "Token tidak ditemukan", "Token not found"))}</h1><p>${escapeHtml(description)}</p><p><a href="${escapeHtml(absolute(origin, "/"))}">${escapeHtml(pick(lang, "Kembali ke screening", "Back to screening"))}</a></p></article>`
  }
}

export const notFoundCopy = (lang: Language): { readonly title: string; readonly description: string } => ({
  title: pick(lang, "404 — Halaman tidak ditemukan | Tideonix", "404 — Page not found | Tideonix"),
  description: pick(
    lang,
    "Halaman yang kamu cari tidak tersedia atau alamatnya sudah berubah. Kembali ke Screening, Radar, atau cari token Solana.",
    "The page you're looking for isn't available or the address has changed. Go back to Screening, Radar, or search for a Solana token."
  )
})

export const notFoundPage = ({ path, lang, origin }: { readonly path: string; readonly lang: Language; readonly origin: string }): RouteContent => {
  const { description, title } = notFoundCopy(lang)
  const safePath = clip(path, 80)
  const target = safePath.startsWith("/") ? safePath : "/"
  return {
    status: 404,
    meta: {
      title,
      description,
      canonical: absolute(origin, localizedPath(target, lang)),
      lang,
      robots: "noindex,follow",
      jsonLd: [siteJsonLd(origin, lang)]
    },
    fallback: [
      `<article class="seo-fallback seo-404">`,
      `<p class="seo-kicker">Tideonix · Error 404</p>`,
      `<h1>${escapeHtml(pick(lang, "Halaman tidak ditemukan", "Page not found"))}</h1>`,
      `<p>${escapeHtml(description)}</p>`,
      `<nav><a href="${escapeHtml(absolute(origin, "/"))}">${escapeHtml(pick(lang, "Kembali ke Screening", "Back to Screening"))}</a> · <a href="${escapeHtml(absolute(origin, RADAR_PATH))}">${escapeHtml(pick(lang, "Buka Radar", "Open Radar"))}</a></nav>`,
      `</article>`
    ].join("")
  }
}

export const robotsTxt = (origin: string): string =>
  [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "",
    `Sitemap: ${origin}/sitemap.xml`,
    ""
  ].join("\n")

export interface SitemapEntry {
  readonly path: string
  readonly lastmod?: number
}

export const sitemapXml = (origin: string, entries: ReadonlyArray<SitemapEntry>): string => {
  const xmlEscape = (value: string): string => value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[character] ?? ""))
  const urls = entries.map(({ path, lastmod }) => {
    const loc = `${origin}${path}`
    return [
      "  <url>",
      `    <loc>${xmlEscape(loc)}</loc>`,
      ...(lastmod === undefined ? [] : [`    <lastmod>${new Date(lastmod).toISOString()}</lastmod>`]),
      "  </url>"
    ].join("\n")
  })
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    ...urls,
    `</urlset>`,
    ""
  ].join("\n")
}

export const ogImageSvg = (): string => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#102d48"/>
      <stop offset="1" stop-color="#000000"/>
    </linearGradient>
    <linearGradient id="tide" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#78f5ef"/>
      <stop offset="1" stop-color="#23a8ff"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <g transform="translate(80 92) scale(2.2)">
    <rect width="64" height="64" rx="16" fill="#071426"/>
    <path d="M10 18h44l-6 9H36l-7 23h-9l7-23H15z" fill="url(#tide)"/>
    <path d="M36 34c5-5 10-5 16-3l-3 6c-6-2-10-1-15 4z" fill="#39b9ff"/>
  </g>
  <text x="80" y="330" fill="#e8f5ff" font-family="Segoe UI, Arial, sans-serif" font-size="82" font-weight="700">Tideonix</text>
  <text x="80" y="405" fill="#a1a1a6" font-family="Segoe UI, Arial, sans-serif" font-size="36">Meteora DLMM Pool Screener · Solana</text>
  <text x="80" y="490" fill="#78f5ef" font-family="Segoe UI, Arial, sans-serif" font-size="28">Verdict, risiko, TVL, volume, dan verifikasi akun on-chain</text>
</svg>`
