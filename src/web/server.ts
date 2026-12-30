import { Config, Duration, Effect, Option } from "effect"
import { fileURLToPath } from "node:url"
import { makeApi } from "./api.ts"
import { readOwnLabelFile } from "../wallets/Labels.ts"
import { loadOwnLabelsFrom } from "../wallets/ownLabels.ts"
import { Tideonix, DEFAULT_FILTER } from "../app/Tideonix.ts"
import { parseAddress } from "../domain/Address.ts"
import { type Language, words } from "../domain/Words.ts"
import page from "./ui/index.html"
import { buildClient, renderHtml, type BuiltClient } from "./page.ts"
import {
  headHtml,
  homePage,
  invalidTokenPage,
  notFoundPage,
  ogImageSvg,
  radarPage,
  robotsTxt,
  sitemapXml,
  tokenPage,
  tokenPath,
  watchlistPage,
  type RouteContent,
  type SitemapEntry
} from "./seo.ts"

const compress = async (request: Request, response: Response): Promise<Response> => {
  const headers = new Headers(response.headers)
  headers.set("vary", "accept-encoding")
  const bytes = await response.bytes()
  if (request.headers.get("accept-encoding")?.includes("gzip") !== true) return new Response(bytes, { status: response.status, headers })
  headers.set("content-encoding", "gzip")
  return new Response(Bun.gzipSync(bytes), { status: response.status, headers })
}

const PUBLIC_URL = process.env["PUBLIC_URL"]?.replace(/\/+$/, "") ?? ""

/** Origin publik untuk canonical dan sitemap; di belakang Cloudflare Tunnel Host aslinya ikut terbawa. */
const publicOrigin = (request: Request): string => {
  if (PUBLIC_URL !== "") return PUBLIC_URL
  const headers = request.headers
  const forwardedHost = headers.get("x-forwarded-host")?.split(",")[0]?.trim()
  const host = forwardedHost || headers.get("host") || new URL(request.url).host
  const forwardedProto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim()
  const isLocal = host === "localhost" || host.startsWith("localhost:") || host === "127.0.0.1" || host.startsWith("127.0.0.1:")
  const proto = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto : isLocal ? "http" : "https"
  return `${proto}://${host}`
}

const languageOf = (url: URL): Language => (url.searchParams.get("lang") === "en" ? "en" : "id")

const decodeAddress = (raw: string): string => {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

const OG_WEBP_PATH = fileURLToPath(new URL("../../docs/desktop.webp", import.meta.url))
const FAVICON_ICO_PATH = fileURLToPath(new URL("./ui/favicon.ico", import.meta.url))
const ICON_SVG_PATH = fileURLToPath(new URL("./ui/icon.svg", import.meta.url))

export const runWeb = Effect.gen(function*() {
  loadOwnLabelsFrom(() => Effect.runPromise(readOwnLabelFile))
  const api = yield* makeApi
  const tideonix = yield* Tideonix
  const run = Effect.runPromiseWith(yield* Effect.context<never>())
  const port = yield* Config.Port("PORT").pipe(Config.withDefault(4321))
  // Hanya bisa dibuka dari komputer ini, kecuali HOST sengaja diubah.
  const hostname = yield* Config.String("HOST").pipe(Config.withDefault("127.0.0.1"))
  const isDev = yield* Config.Boolean("TIDEONIX_DEV").pipe(Config.withDefault(process.env["BINAR_DEV"] === "1"))

  // Di dev HTMLBundle tetap dipakai supaya hot reload jalan; di produksi halaman dirakit dari build memori.
  const client: BuiltClient | null = isDev
    ? null
    : yield* Effect.promise(() => buildClient().catch((error) => {
      console.error("Build UI gagal, halaman memakai HTMLBundle:", error)
      return null
    }))

  const readWithTimeout = <A, E>(effect: Effect.Effect<A, E>, ms: number): Promise<A | null> =>
    run(effect.pipe(
      Effect.timeoutOption(Duration.millis(ms)),
      Effect.match({
        onSuccess: (result) => (Option.isSome(result) ? result.value : null),
        onFailure: () => null
      })
    ))

  const respond = async (request: Request, response: Effect.Effect<Response>): Promise<Response> =>
    compress(request, await run(response))

  const sendPage = (request: Request, content: RouteContent): Promise<Response> => {
    if (client === null) return Promise.resolve(new Response("Halaman belum dibangun", { status: 503 }))
    const html = renderHtml(client.template, {
      lang: content.meta.lang,
      head: headHtml(content.meta),
      fallback: content.fallback
    })
    return compress(request, new Response(html, {
      status: content.status ?? 200,
      headers: {
        "content-type": "text/html;charset=utf-8",
        "cache-control": "no-cache"
      }
    }))
  }

  const handleHome = async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    const origin = publicOrigin(request)
    const screen = await readWithTimeout(tideonix.screen(DEFAULT_FILTER), 3_000)
    return sendPage(request, homePage({ lang: languageOf(url), origin, screen }))
  }

  const handleRadar = async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    const origin = publicOrigin(request)
    const radar = await readWithTimeout(tideonix.radar, 3_000)
    return sendPage(request, radarPage({ lang: languageOf(url), origin, radar }))
  }

  const handleWatchlist = (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    return sendPage(request, watchlistPage({ lang: languageOf(url), origin: publicOrigin(request) }))
  }

  const handleToken = async (request: Request, rawAddress: string): Promise<Response> => {
    const url = new URL(request.url)
    const origin = publicOrigin(request)
    const lang = languageOf(url)
    const address = decodeAddress(rawAddress)
    const parsed = await run(parseAddress(address).pipe(
      Effect.match({
        onSuccess: (value) => value,
        onFailure: () => null
      })
    ))
    if (parsed === null) return sendPage(request, invalidTokenPage({ address, lang, origin }))
    // Pindaian holder pertama bisa beberapa detik; crawler tetap dapat meta lengkap.
    const report = await readWithTimeout(tideonix.inspect(parsed), 10_000)
    return sendPage(request, tokenPage({ address: parsed, lang, origin, report }))
  }

  const handleRobots = (request: Request): Promise<Response> =>
    compress(request, new Response(robotsTxt(publicOrigin(request)), {
      headers: { "content-type": "text/plain;charset=utf-8", "cache-control": "public, max-age=3600" }
    }))

  const handleSitemap = async (request: Request): Promise<Response> => {
    const origin = publicOrigin(request)
    const screen = await readWithTimeout(tideonix.screen(DEFAULT_FILTER), 3_000)
    const seen = new Set<string>()
    const entries: Array<SitemapEntry> = []
    const add = (path: string, lastmod?: number): void => {
      if (seen.has(path)) return
      seen.add(path)
      entries.push(lastmod === undefined ? { path } : { path, lastmod })
    }
    add("/", screen?.generatedAt)
    add("/?lang=en", screen?.generatedAt)
    add("/radar")
    add("/radar?lang=en")
    for (const { pool } of screen?.pools.slice(0, 60) ?? []) {
      for (const address of [pool.address, pool.base.address]) {
        add(tokenPath(address), screen?.generatedAt)
        add(`${tokenPath(address)}?lang=en`, screen?.generatedAt)
      }
    }
    return compress(request, new Response(sitemapXml(origin, entries), {
      headers: { "content-type": "application/xml;charset=utf-8", "cache-control": "public, max-age=3600" }
    }))
  }

  let ogCache: ArrayBuffer | null | undefined
  const ogBytes = async (): Promise<ArrayBuffer | null> => {
    if (ogCache !== undefined) return ogCache
    try {
      const file = Bun.file(OG_WEBP_PATH)
      ogCache = (await file.exists()) ? await file.arrayBuffer() : null
    } catch {
      ogCache = null
    }
    return ogCache
  }

  const handleOg = async (request: Request): Promise<Response> => {
    const bytes = await ogBytes()
    return compress(request, bytes === null
      ? new Response(ogImageSvg(), { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } })
      : new Response(bytes, { headers: { "content-type": "image/webp", "cache-control": "public, max-age=86400" } }))
  }

  const handleOgSvg = (request: Request): Promise<Response> =>
    compress(request, new Response(ogImageSvg(), {
      headers: { "content-type": "image/svg+xml;charset=utf-8", "cache-control": "public, max-age=86400" }
    }))

  const fileBytes = async (path: string): Promise<ArrayBuffer | null> => {
    try {
      const file = Bun.file(path)
      return (await file.exists()) ? await file.arrayBuffer() : null
    } catch {
      return null
    }
  }

  const missingFile = (): Response =>
    new Response("Tidak ditemukan", { status: 404, headers: { "cache-control": "no-store" } })

  // Path tetap: Google tidak memakai SVG, dan nama ber-hash berubah tiap build.
  const handleFavicon = async (): Promise<Response> => {
    const bytes = await fileBytes(FAVICON_ICO_PATH)
    return bytes === null
      ? missingFile()
      : new Response(bytes, { headers: { "content-type": "image/x-icon", "cache-control": "public, max-age=86400" } })
  }

  const handleIconSvg = async (request: Request): Promise<Response> => {
    const bytes = await fileBytes(ICON_SVG_PATH)
    return bytes === null
      ? missingFile()
      : compress(request, new Response(bytes, {
        headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" }
      }))
  }

  const handleAsset = (request: Request): Response | null => {
    if (client === null) return null
    const pathname = new URL(request.url).pathname
    const asset = client.assets.get(pathname)
    if (asset === undefined) return null
    const useGzip = asset.gzip !== null && request.headers.get("accept-encoding")?.includes("gzip") === true
    return new Response(useGzip ? asset.gzip : asset.body, {
      headers: {
        "content-type": asset.contentType,
        "cache-control": "public, max-age=31536000, immutable",
        "vary": "accept-encoding",
        ...(useGzip ? { "content-encoding": "gzip" } : {})
      }
    })
  }

  const ASSET_EXT = /\.(?:js|mjs|css|svg|png|webp|ico|woff2|json|map|txt|xml)$/i

  const apiNotFound = (): Response =>
    Response.json(
      { words: words("Endpoint tidak ditemukan.", "Endpoint not found.") },
      { status: 404, headers: { "cache-control": "no-store" } }
    )

  const handleNotFound = (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    if (url.pathname.startsWith("/api/")) return Promise.resolve(apiNotFound())
    if (client === null || ASSET_EXT.test(url.pathname)) {
      return Promise.resolve(new Response("Tidak ditemukan", { status: 404, headers: { "cache-control": "no-store" } }))
    }
    return sendPage(request, notFoundPage({ path: url.pathname, lang: languageOf(url), origin: publicOrigin(request) }))
  }

  const server = yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        port,
        hostname,
        idleTimeout: 120,
        development: isDev ? { hmr: true, console: true } : false,
        routes: {
          "/": client === null ? page : handleHome,
          "/radar": client === null ? page : handleRadar,
          "/watchlist": client === null ? page : handleWatchlist,
          "/token/:address": client === null ? page : (request) => handleToken(request, request.params.address),
          "/robots.txt": handleRobots,
          "/sitemap.xml": handleSitemap,
          "/og.webp": handleOg,
          "/og.svg": handleOgSvg,
          "/favicon.ico": handleFavicon,
          "/icon.svg": handleIconSvg,
          "/api/screen": { GET: (request) => respond(request, api.screen(request.url)) },
          "/api/pools": { GET: (request) => respond(request, api.pools(request.url)) },
          "/api/radar": { GET: (request) => respond(request, api.radar) },
          "/api/token/:address": { GET: (request) => respond(request, api.token(request.params.address, request.url)) },
          "/api/wallets": { GET: (request) => respond(request, api.wallets(request.url)) },
          "/api/traders": { GET: (request) => respond(request, api.traders(request.url)) },
          "/api/relays": { GET: (request) => respond(request, api.relays(request.url)) },
          // Aturan alert disimpan per browser (localStorage), sama seperti di Vercel.
          "/api/alerts": { GET: () => new Response(null, { status: 204 }) },
          "/api/labels": { GET: (request) => respond(request, api.labels()) },
          "/api/chart/:address": { GET: (request) => respond(request, api.chart(request.params.address, request.url)) },
          "/api/*": apiNotFound,
          "/*": client === null ? page : (request) => handleAsset(request) ?? handleNotFound(request)
        },
        fetch: (request) => handleAsset(request) ?? handleNotFound(request)
      })
    ),
    (running) => Effect.promise(() => running.stop(true))
  )
  yield* Effect.logInfo(`Web aktif di ${server.url}`)
  return yield* Effect.never
}).pipe(Effect.scoped)
