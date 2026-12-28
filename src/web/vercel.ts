import { Effect, ManagedRuntime } from "effect"
import { Tideonix } from "../app/Tideonix.ts"
import { makeApi } from "./api.ts"

type Api = Effect.Success<typeof makeApi>

// Dibuat sekali per instance, supaya cache di Tideonix bertahan antar request.
const runtime = ManagedRuntime.make(Tideonix.layer)

/** Jawaban sukses disimpan CDN Vercel, jadi pengunjung yang bersamaan tidak masing-masing memakai kuota RPC. */
export const handle = async (route: (api: Api) => Effect.Effect<Response>): Promise<Response> => {
  const response = await runtime.runPromise(Effect.flatMap(makeApi, route))
  if (response.ok && !response.headers.has("vercel-cdn-cache-control")) response.headers.set("vercel-cdn-cache-control", "max-age=45")
  return response
}
