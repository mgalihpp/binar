import { Effect } from "effect"
import { Tideonix, DEFAULT_FILTER } from "../app/Tideonix.ts"
import { parseAddress } from "../domain/Address.ts"
import { type SourceError, UserInputError } from "../domain/Errors.ts"
import { words } from "../domain/Words.ts"
import { POOL_KINDS, TIMEFRAMES } from "../domain/Pool.ts"
import { readOwnLabelFile } from "../wallets/Labels.ts"

const MAX_FILTER = 1e12
const amount = (raw: string | null, fallback: number): number => {
  const value = raw === null || raw === "" ? fallback : Number(raw)
  return Number.isFinite(value) ? Math.min(MAX_FILTER, Math.max(0, Math.round(value))) : fallback
}

const MAX_ADDRESSES = 60

/** Jawaban yang belum lengkap tidak boleh disimpan CDN, supaya pertanyaan yang sama berikutnya dibaca ulang. */
export const toResponse = <A>(effect: Effect.Effect<A, SourceError | UserInputError>, isComplete: (body: A) => boolean = () => true, cdnSeconds?: number): Effect.Effect<Response> =>
  effect.pipe(Effect.match({
    onSuccess: (body) => Response.json(body, { headers: { "cache-control": "no-store", ...(!isComplete(body) ? { "vercel-cdn-cache-control": "no-store" } : cdnSeconds === undefined ? {} : { "vercel-cdn-cache-control": `max-age=${cdnSeconds}` }) } }),
    onFailure: ({ _tag, words }) =>
      Response.json({ words }, { status: _tag === "UserInputError" ? 400 : 502, headers: { "cache-control": "no-store" } })
  }))

const listOf = (raw: string | null): ReadonlyArray<string> => [...new Set((raw ?? "").split(",").filter((item) => item !== ""))]

const parseAddresses = (raw: string | null) => {
  const addresses = listOf(raw)
  return addresses.length > MAX_ADDRESSES
    ? Effect.fail(new UserInputError({ words: words(`Maksimal ${MAX_ADDRESSES} alamat sekaligus.`, `Up to ${MAX_ADDRESSES} addresses at a time.`) }))
    : Effect.forEach(addresses, parseAddress)
}

const MAX_SIGNATURES = 30
/** Pemilik sebuah transaksi tidak pernah berubah. */
const OWNERS_CDN_SECONDS = 86_400
const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/

const parseSignatures = (raw: string | null) => {
  const signatures = listOf(raw)
  return signatures.length > MAX_SIGNATURES || !signatures.every((signature) => SIGNATURE.test(signature))
    ? Effect.fail(new UserInputError({ words: words(`Isi maksimal ${MAX_SIGNATURES} signature transaksi yang sah.`, `Enter up to ${MAX_SIGNATURES} valid transaction signatures.`) }))
    : Effect.succeed(signatures)
}

/** Dipakai bersama oleh server lokal dan function Vercel. */
export const makeApi = Effect.map(Tideonix, (tideonix) => ({
  screen: (url: string) => {
    const params = new URL(url).searchParams
    return toResponse(tideonix.screen({
      minTvl: amount(params.get("minTvl"), DEFAULT_FILTER.minTvl),
      minVolume: amount(params.get("minVolume"), DEFAULT_FILTER.minVolume)
    }))
  },
  pools: (url: string) => toResponse(Effect.flatMap(parseAddresses(new URL(url).searchParams.get("addresses")), tideonix.pools)),
  radar: toResponse(tideonix.radar),
  token: (address: string, url?: string) => {
    const part = url === undefined ? null : new URL(url).searchParams.get("part")
    if (part === "summary") return toResponse(Effect.flatMap(parseAddress(address), tideonix.summary))
    if (part === "holders") {
      return toResponse(
        Effect.flatMap(parseAddress(address), tideonix.holders),
        (body) => body.holders.status === "ok" && body.labels.status === "ok"
      )
    }
    if (part === "bins") return toResponse(Effect.flatMap(parseAddress(address), tideonix.bins), (body) => body.bins.status === "ok")
    if (part === "lps") return toResponse(Effect.flatMap(parseAddress(address), tideonix.lps), (body) => body.lps.status === "ok")
    return toResponse(Effect.flatMap(parseAddress(address), tideonix.inspect))
  },
  wallets: (url: string) => {
    const params = new URL(url).searchParams
    return toResponse(Effect.gen(function*() {
      const mint = yield* parseAddress(params.get("mint") ?? "")
      return yield* tideonix.wallets(mint, yield* parseAddresses(params.get("addresses")))
    }))
  },
  traders: (url: string) => {
    const params = new URL(url).searchParams
    const signatures = params.get("signatures")
    return toResponse(Effect.gen(function*() {
      const mint = yield* parseAddress(params.get("mint") ?? "")
      return yield* tideonix.traders(mint, yield* parseSignatures(signatures))
    }), (owners) => owners.length === listOf(signatures).length, OWNERS_CDN_SECONDS)
  },
  relays: (url: string) => {
    const params = new URL(url).searchParams
    return toResponse(Effect.gen(function*() {
      const mint = yield* parseAddress(params.get("mint") ?? "")
      return yield* tideonix.relays(mint, yield* parseAddress(params.get("wallet") ?? ""))
    }))
  },
  labels: () => toResponse(readOwnLabelFile),
  chart: (address: string, url: string) => {
    const params = new URL(url).searchParams
    const timeframe = TIMEFRAMES.find((key) => key === params.get("timeframe")) ?? "1h"
    const kind = POOL_KINDS.find((key) => key === params.get("kind")) ?? "dlmm"
    return toResponse(Effect.flatMap(parseAddress(address), (pool) => tideonix.chart({ address: pool, kind }, timeframe)))
  }
}))
