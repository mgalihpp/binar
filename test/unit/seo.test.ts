import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { assessPool } from "../../src/domain/Assessment.ts"
import type { TokenReport } from "../../src/domain/Report.ts"
import { words } from "../../src/domain/Words.ts"
import {
  clip,
  escapeHtml,
  headHtml,
  homePage,
  invalidTokenPage,
  notFoundCopy,
  notFoundPage,
  radarPage,
  robotsTxt,
  sitemapXml,
  tokenCopy,
  tokenPage,
  watchlistPage
} from "../../src/web/seo.ts"
import { buildClient, renderHtml } from "../../src/web/page.ts"
import { capturedAt, pools } from "./fixtures.ts"

const verification = { kind: "verified", slot: 1, priceGapPct: 0 } as const
const pool = pools.scaled
const assessment = assessPool({ pool, mints: [], verification, now: capturedAt })
const unavailable = { status: "unavailable" as const, reason: words("tidak tersedia", "unavailable") }

const makeReport = (overrides: Partial<TokenReport> = {}): TokenReport => ({
  generatedAt: capturedAt,
  mint: pool.base.address,
  token: pool.base,
  facts: {
    address: pool.base.address,
    program: "spl-token",
    decimals: 6,
    uiMultiplier: 1,
    supply: 1e9,
    mintAuthority: null,
    freezeAuthority: null,
    permanentDelegate: null,
    transferFeeBps: 0,
    transferFeeAuthority: null,
    transferHookProgram: null,
    defaultFrozen: false,
    paused: false,
    pauseAuthority: null,
    nonTransferable: false,
    slot: 1
  },
  mintRisks: [],
  poolCount: 1,
  pools: [assessment],
  focus: assessment,
  bins: unavailable,
  lps: unavailable,
  holders: unavailable,
  labels: unavailable,
  ...overrides
})

const ORIGIN = "https://tideonix.fun"

test("teks berbahaya dari token di-escape di head dan isi halaman", () => {
  expect(escapeHtml(`<script>"&'`)).toBe("&lt;script&gt;&quot;&amp;&#39;")
  expect(clip("nama yang sangat panjang sekali", 12)).toEndWith("…")
  const hostile = makeReport({
    token: { ...pool.base, symbol: `<img src=x>`, name: `</title><script>alert(1)</script>` }
  })
  const page = tokenPage({ address: pool.base.address, lang: "id", origin: ORIGIN, report: hostile })
  const head = headHtml(page.meta)
  expect(head).not.toContain("<img src=x>")
  expect(head).not.toContain("</title><script>")
  expect(page.fallback).not.toContain("<script>alert(1)</script>")
  expect(page.fallback).toContain("&lt;img src=x&gt;")
})

test("halaman token punya judul, canonical, hreflang, Open Graph, dan JSON-LD", () => {
  const report = makeReport()
  const page = tokenPage({ address: pool.base.address, lang: "id", origin: ORIGIN, report })
  expect(page.meta.title).toContain(pool.base.symbol)
  expect(page.meta.title).toContain("Tideonix")
  expect(page.meta.description).toContain("verdict")
  expect(page.meta.canonical).toBe(`${ORIGIN}/token/${pool.base.address}`)
  expect(page.meta.alternates?.en).toBe(`${ORIGIN}/token/${pool.base.address}?lang=en`)
  expect(page.meta.image).toBe(`${ORIGIN}/og.webp`)
  const head = headHtml(page.meta)
  expect(head).toContain('<link rel="canonical" href="')
  expect(head).toContain('hreflang="en"')
  expect(head).toContain('property="og:title"')
  expect(head).toContain('name="twitter:card" content="summary_large_image"')
  expect(head).toContain('type="application/ld+json"')
  expect(head).toContain('"@type":"BreadcrumbList"')
  expect(page.fallback).toContain(pool.base.symbol)
  expect(page.fallback).toContain(`${ORIGIN}/token/${pool.address}`)
  expect(page.fallback).toContain("Laporan Token Solana")
})

test("versi Inggris memakai teks Inggris dan query lang di canonical", () => {
  const report = makeReport()
  const page = tokenPage({ address: pool.base.address, lang: "en", origin: ORIGIN, report })
  expect(page.meta.title).toContain("Price & Meteora Pools")
  expect(page.meta.description).toContain("on Meteora DLMM")
  expect(page.meta.canonical).toBe(`${ORIGIN}/token/${pool.base.address}?lang=en`)
  expect(page.meta.alternates?.id).toBe(`${ORIGIN}/token/${pool.base.address}`)
  expect(tokenCopy({ address: pool.base.address, lang: "en", report }).title).toBe(page.meta.title)
})

test("halaman token tanpa laporan tetap punya meta, alamat tidak valid 404 noindex", () => {
  const empty = tokenPage({ address: pool.base.address, lang: "id", origin: ORIGIN, report: null })
  expect(empty.meta.title).toContain("Cek Token Solana")
  expect(empty.status).toBeUndefined()
  const invalid = invalidTokenPage({ address: "bukan-alamat", lang: "id", origin: ORIGIN })
  expect(invalid.status).toBe(404)
  expect(invalid.meta.robots).toBe("noindex,follow")
  expect(headHtml(invalid.meta)).toContain('name="robots" content="noindex,follow"')
})

test("daftar dan watchlist: meta, fallback, dan noindex", () => {
  const screen = {
    generatedAt: capturedAt,
    filter: { minTvl: 0, minVolume: 0 },
    scanned: 1,
    matched: 1,
    pools: [assessment]
  }
  const home = homePage({ lang: "id", origin: ORIGIN, screen })
  expect(home.meta.canonical).toBe(`${ORIGIN}/`)
  expect(headHtml(home.meta)).toContain('"@type":"ItemList"')
  expect(home.fallback).toContain(assessment.pool.name)
  expect(home.fallback).toContain(`${ORIGIN}/token/${assessment.pool.address}`)
  expect(homePage({ lang: "id", origin: ORIGIN, screen: null }).fallback).toContain("Screener Pool Meteora DLMM")

  const radar = radarPage({
    lang: "en",
    origin: ORIGIN,
    radar: { generatedAt: capturedAt, scanned: 1, hits: [{ assessment, pulse: pool.day, signals: [] }] }
  })
  expect(radar.meta.title).toContain("Meteora DLMM Pool Radar")
  expect(radar.meta.canonical).toBe(`${ORIGIN}/radar?lang=en`)
  expect(radar.fallback).toContain(assessment.pool.name)

  const watch = watchlistPage({ lang: "id", origin: ORIGIN })
  expect(watch.meta.robots).toBe("noindex,follow")
  expect(watch.meta.canonical).toBe(`${ORIGIN}/watchlist`)
})

test("halaman 404 punya status 404, noindex, tautan balik, dan meng-escape canonical", () => {
  const idPage = notFoundPage({ path: `/tidak-ada/<script>alert(1)</script>`, lang: "id", origin: ORIGIN })
  expect(idPage.status).toBe(404)
  expect(idPage.meta.robots).toBe("noindex,follow")
  expect(idPage.meta.title).toBe(notFoundCopy("id").title)
  expect(headHtml(idPage.meta)).toContain('name="robots" content="noindex,follow"')
  expect(headHtml(idPage.meta)).not.toContain("<script>alert(1)</script>")
  expect(idPage.fallback).not.toContain("seo-path")
  expect(idPage.fallback).toContain(`${ORIGIN}/`)
  expect(idPage.fallback).toContain(`${ORIGIN}/radar`)

  const enPage = notFoundPage({ path: "/missing", lang: "en", origin: ORIGIN })
  expect(enPage.status).toBe(404)
  expect(enPage.meta.title).toContain("Page not found")
  expect(enPage.fallback).toContain("Back to Screening")
  expect(enPage.fallback).not.toContain("/missing")
})

test("robots.txt dan sitemap.xml memakai origin serta alamat yang di-escape", () => {
  expect(robotsTxt(ORIGIN)).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`)
  expect(robotsTxt(ORIGIN)).toContain("Allow: /")
  expect(robotsTxt(ORIGIN)).not.toContain("Disallow: /api/")
  const xml = sitemapXml(ORIGIN, [
    { path: "/", lastmod: capturedAt },
    { path: `/token/${pool.address}` }
  ])
  expect(xml).toContain(`<loc>${ORIGIN}/</loc>`)
  expect(xml).toContain(`<loc>${ORIGIN}/token/${pool.address}</loc>`)
  expect(xml).toContain("<lastmod>")
  expect(sitemapXml(ORIGIN, [{ path: `/token/a&b` }])).toContain("a&amp;b")
})

test("favicon memakai path tetap /favicon.ico, bukan SVG ber-hash", async () => {
  const source = readFileSync(resolve(import.meta.dir, "../../src/web/ui/index.html"), "utf8")
  expect(source).toContain('<link rel="icon" href="./favicon.ico" sizes="any" />')
  expect(source).not.toContain('href="./icon.svg"')
  const ico = readFileSync(resolve(import.meta.dir, "../../src/web/ui/favicon.ico"))
  expect([...ico.subarray(0, 4)]).toEqual([0, 0, 1, 0])
  const client = await buildClient()
  expect(client.template).toContain('<link rel="icon" href="/favicon.ico" sizes="any" />')
  expect(client.template).not.toMatch(/rel="icon" href="\/favicon-[^"]+\.ico"/)
  expect(client.template).not.toMatch(/rel="icon" href="\/icon-[^"]+\.svg"/)
})

test("renderHtml mengganti blok SEO, bahasa, dan isi awal root", () => {
  const template = `<!doctype html><html lang="id"><head><!-- seo:start --><title>lama</title><!-- seo:end --></head><body><div id="root"></div></body></html>`
  const html = renderHtml(template, { lang: "en", head: "<title>baru</title>", fallback: "<h1>$& aman</h1>" })
  expect(html).toContain('<html lang="en">')
  expect(html).not.toContain("<title>lama</title>")
  expect(html).toContain("<title>baru</title>")
  expect(html).toContain('<div id="root"><h1>$& aman</h1></div>')
})
