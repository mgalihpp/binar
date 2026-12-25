import { Effect } from "effect"
import { Binar, DEFAULT_FILTER } from "../app/Binar.ts"
import { parseAddress } from "../domain/Address.ts"
import type { SourceError, UserInputError } from "../domain/Errors.ts"
import { POOL_KINDS, TIMEFRAMES } from "../domain/Pool.ts"

const MAX_FILTER = 1e12
const amount = (raw: string | null, fallback: number): number => {
  const value = raw === null || raw === "" ? fallback : Number(raw)
  return Number.isFinite(value) ? Math.min(MAX_FILTER, Math.max(0, Math.round(value))) : fallback
}

const toResponse = <A>(effect: Effect.Effect<A, SourceError | UserInputError>): Effect.Effect<Response> =>
  effect.pipe(Effect.match({
    onSuccess: (body) => Response.json(body, { headers: { "cache-control": "no-store" } }),
    onFailure: ({ _tag, words }) =>
      Response.json({ words }, { status: _tag === "UserInputError" ? 400 : 502, headers: { "cache-control": "no-store" } })
  }))

/** Dipakai bersama oleh server lokal dan function Vercel. */
export const makeApi = Effect.map(Binar, (binar) => ({
  screen: (url: string) => {
    const params = new URL(url).searchParams
    return toResponse(binar.screen({
      minTvl: amount(params.get("minTvl"), DEFAULT_FILTER.minTvl),
      minVolume: amount(params.get("minVolume"), DEFAULT_FILTER.minVolume)
    }))
  },
  radar: toResponse(binar.radar),
  token: (address: string) => toResponse(Effect.flatMap(parseAddress(address), binar.inspect)),
  chart: (address: string, url: string) => {
    const params = new URL(url).searchParams
    const timeframe = TIMEFRAMES.find((key) => key === params.get("timeframe")) ?? "1h"
    const kind = POOL_KINDS.find((key) => key === params.get("kind")) ?? "dlmm"
    return toResponse(Effect.flatMap(parseAddress(address), (pool) => binar.chart({ address: pool, kind }, timeframe)))
  }
}))
