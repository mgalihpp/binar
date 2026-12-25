import { Config, Effect } from "effect"
import { Binar, DEFAULT_FILTER } from "../app/Binar.ts"
import { parseAddress } from "../domain/Address.ts"
import type { SourceError, UserInputError } from "../domain/Errors.ts"
import page from "./ui/index.html"

const json = (request: Request, body: unknown, status = 200): Response => {
  const bytes = Buffer.from(JSON.stringify(body))
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", vary: "accept-encoding" }
  return request.headers.get("accept-encoding")?.includes("gzip") === true
    ? new Response(Bun.gzipSync(bytes), { status, headers: { ...headers, "content-encoding": "gzip" } })
    : new Response(bytes, { status, headers })
}

const MAX_FILTER = 1e12
const amount = (raw: string | null, fallback: number): number => {
  const value = raw === null || raw === "" ? fallback : Number(raw)
  return Number.isFinite(value) ? Math.min(MAX_FILTER, Math.max(0, Math.round(value))) : fallback
}

export const runWeb = Effect.gen(function*() {
  const binar = yield* Binar
  const run = Effect.runPromiseWith(yield* Effect.context<never>())
  const port = yield* Config.Port("PORT").pipe(Config.withDefault(4321))
  // Hanya bisa dibuka dari komputer ini, kecuali HOST sengaja diubah.
  const hostname = yield* Config.String("HOST").pipe(Config.withDefault("127.0.0.1"))

  const respond = <A>(request: Request, effect: Effect.Effect<A, SourceError | UserInputError>): Promise<Response> =>
    run(effect.pipe(Effect.match({
      onSuccess: (body) => json(request, body),
      onFailure: ({ _tag, words }) => json(request, { words }, _tag === "UserInputError" ? 400 : 502)
    })))

  const server = yield* Effect.acquireRelease(
    Effect.sync(() =>
      Bun.serve({
        port,
        hostname,
        idleTimeout: 120,
        development: false,
        routes: {
          "/": page,
          "/token/:address": page,
          "/radar": page,
          "/api/screen": {
            GET: (request) => {
              const params = new URL(request.url).searchParams
              return respond(request, binar.screen({
                minTvl: amount(params.get("minTvl"), DEFAULT_FILTER.minTvl),
                minVolume: amount(params.get("minVolume"), DEFAULT_FILTER.minVolume)
              }))
            }
          },
          "/api/radar": { GET: (request) => respond(request, binar.radar) },
          "/api/token/:address": {
            GET: (request) => respond(request, Effect.flatMap(parseAddress(request.params.address), binar.inspect))
          }
        },
        fetch: () => new Response("Tidak ditemukan", { status: 404 })
      })
    ),
    (running) => Effect.promise(() => running.stop(true))
  )
  yield* Effect.logInfo(`Web aktif di ${server.url}`)
  return yield* Effect.never
}).pipe(Effect.scoped)
