import { Config, Effect } from "effect"
import { makeApi } from "./api.ts"
import page from "./ui/index.html"

const compress = async (request: Request, response: Response): Promise<Response> => {
  const headers = new Headers(response.headers)
  headers.set("vary", "accept-encoding")
  const bytes = await response.bytes()
  if (request.headers.get("accept-encoding")?.includes("gzip") !== true) return new Response(bytes, { status: response.status, headers })
  headers.set("content-encoding", "gzip")
  return new Response(Bun.gzipSync(bytes), { status: response.status, headers })
}

export const runWeb = Effect.gen(function*() {
  const api = yield* makeApi
  const run = Effect.runPromiseWith(yield* Effect.context<never>())
  const port = yield* Config.Port("PORT").pipe(Config.withDefault(4321))
  // Hanya bisa dibuka dari komputer ini, kecuali HOST sengaja diubah.
  const hostname = yield* Config.String("HOST").pipe(Config.withDefault("127.0.0.1"))

  const respond = async (request: Request, response: Effect.Effect<Response>): Promise<Response> =>
    compress(request, await run(response))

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
          "/api/screen": { GET: (request) => respond(request, api.screen(request.url)) },
          "/api/radar": { GET: (request) => respond(request, api.radar) },
          "/api/token/:address": { GET: (request) => respond(request, api.token(request.params.address)) },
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
