import { Config, Effect } from "effect"
import { makeApi, toResponse } from "./api.ts"
import { ruleFile } from "../alerts/ruleFile.ts"
import { UserInputError } from "../domain/Errors.ts"
import { parseRule } from "../domain/TradeAlert.ts"
import { words } from "../domain/Words.ts"
import page from "./ui/index.html"

const compress = async (request: Request, response: Response): Promise<Response> => {
  const headers = new Headers(response.headers)
  headers.set("vary", "accept-encoding")
  const bytes = await response.bytes()
  if (request.headers.get("accept-encoding")?.includes("gzip") !== true) return new Response(bytes, { status: response.status, headers })
  headers.set("content-encoding", "gzip")
  return new Response(Bun.gzipSync(bytes), { status: response.status, headers })
}

/** Hanya ada di server sendiri: di Vercel tidak ada file yang bertahan, jadi aturannya cukup di browser. */
const saveRule = (request: Request) =>
  Effect.promise(() => request.json().catch(() => null)).pipe(Effect.flatMap((body) => {
    const rule = parseRule(body)
    return rule === null
      ? Effect.fail(new UserInputError({ words: words("Isi alert tidak sah.", "That alert isn't valid.") }))
      : ruleFile.save(rule)
  }))

export const runWeb = Effect.gen(function*() {
  const api = yield* makeApi
  const run = Effect.runPromiseWith(yield* Effect.context<never>())
  const port = yield* Config.Port("PORT").pipe(Config.withDefault(4321))
  // Hanya bisa dibuka dari komputer ini, kecuali HOST sengaja diubah.
  const hostname = yield* Config.String("HOST").pipe(Config.withDefault("127.0.0.1"))
  const isDev = yield* Config.Boolean("TIDEONIX_DEV").pipe(Config.withDefault(process.env["BINAR_DEV"] === "1"))

  const respond = async (request: Request, response: Effect.Effect<Response>): Promise<Response> =>
    compress(request, await run(response))

  const server = yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        port,
        hostname,
        idleTimeout: 120,
        development: isDev ? { hmr: true, console: true } : false,
        routes: {
          "/": page,
          "/token/:address": page,
          "/radar": page,
          "/watchlist": page,
          "/api/screen": { GET: (request) => respond(request, api.screen(request.url)) },
          "/api/pools": { GET: (request) => respond(request, api.pools(request.url)) },
          "/api/radar": { GET: (request) => respond(request, api.radar) },
          "/api/token/:address": { GET: (request) => respond(request, api.token(request.params.address)) },
          "/api/wallets": { GET: (request) => respond(request, api.wallets(request.url)) },
          "/api/traders": { GET: (request) => respond(request, api.traders(request.url)) },
          "/api/relays": { GET: (request) => respond(request, api.relays(request.url)) },
          "/api/alerts": {
            GET: (request) => respond(request, toResponse(ruleFile.read)),
            PUT: (request) => respond(request, toResponse(saveRule(request)))
          },
          "/api/alerts/:mint": { DELETE: (request) => respond(request, toResponse(ruleFile.remove(request.params.mint))) },
          "/api/chart/:address": { GET: (request) => respond(request, api.chart(request.params.address, request.url)) }
        },
        fetch: () => new Response("Tidak ditemukan", { status: 404 })
      })
    ),
    (running) => Effect.promise(() => running.stop(true))
  )
  yield* Effect.logInfo(`Web aktif di ${server.url}`)
  return yield* Effect.never
}).pipe(Effect.scoped)
