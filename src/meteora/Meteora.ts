import type { Address } from "@solana/addresses"
import { Cache, Clock, Context, Duration, Effect, Exit, Layer, Semaphore } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { CANDLE_MS, type Candle, joinCandles } from "../domain/Chart.ts"
import type { SourceError } from "../domain/Errors.ts"
import type { Pool, PoolKind, PoolWindow, Timeframe } from "../domain/Pool.ts"
import type { ScreenFilter } from "../domain/Report.ts"
import type { LpRecord } from "../domain/Wallet.ts"
import { requestJson } from "../http.ts"
import { GeckoOhlcvPage, geckoMinuteParams, geckoMinuteUrl, quoteUsdOf, toMinuteCandles } from "../gecko/ohlcv.ts"
import { DATA_API, ohlcvParams, toCandles } from "./ohlcv.ts"
import { toPool, toWindow } from "./toPool.ts"
import { DiscoveryPage, DlmmPage, OhlcvPage, PoolSides, PortfolioTotal } from "./Wire.ts"

const DISCOVERY = "https://pool-discovery-api.datapi.meteora.ag"
const MAX_PAGE_SIZE = 1000
const TOKEN_POOL_LIMIT = 50
const TIMEOUT_MS = 15_000
/** Endpoint opsional/belum resmi tidak boleh menahan daftar utama atau laporan pool. */
const PRO_PACE_TIMEOUT_MS = 5_000
const PRO_PACE_RETRIES = 0
const LP_RECORD_TIMEOUT_MS = 5_000
const LP_RECORD_RETRIES = 1
const LP_RECORD_TTL = Duration.minutes(5)
const LP_RECORD_CAPACITY = 512
/** Meteora menolak rentang yang lebih panjang dari ini, jadi riwayat diambil per potongan. */
const CANDLES_PER_PAGE = 96
const CANDLE_PAGES = 4
/** Satu permintaan GeckoTerminal paling banyak 1000 candle. 5m memuat sekitar 32 jam, jadi 1m diambil dua halaman. */
const MINUTE_PAGE = 1000
const MINUTE_PAGES = 2

export interface PoolPage {
  readonly matched: number
  readonly pools: ReadonlyArray<Pool>
}

interface Query {
  readonly filter: string
  readonly sort: string
  readonly limit: number
  readonly timeframe?: Timeframe
}

export class Meteora extends Context.Service<Meteora, {
  readonly screen: (filter: ScreenFilter) => Effect.Effect<PoolPage, SourceError>
  /** Aktivitas jendela pendek per alamat pool. */
  readonly pulses: (
    timeframe: Timeframe,
    filter: ScreenFilter
  ) => Effect.Effect<ReadonlyMap<Address, PoolWindow>, SourceError>
  readonly poolsOf: (mint: Address) => Effect.Effect<PoolPage, SourceError>
  /** Alamat yang tidak dikenal Meteora tidak ikut di hasilnya. */
  readonly poolsAt: (addresses: ReadonlyArray<Address>) => Effect.Effect<ReadonlyArray<Pool>, SourceError>
  readonly candles: (pool: Pick<Pool, "address" | "kind">, timeframe: Timeframe) => Effect.Effect<ReadonlyArray<Candle>, SourceError>
  readonly lpRecord: (wallet: Address) => Effect.Effect<LpRecord, SourceError>
}>()("tideonix/meteora/Meteora") {
  static readonly layerWithoutHttp = Layer.effect(
    Meteora,
    Effect.gen(function*() {
      const http = yield* HttpClient.HttpClient
      const slots = yield* Semaphore.make(8)
      // Antrean terpisah supaya cek portofolio LP tidak menahan daftar pool dan chart.
      const lpSlots = yield* Semaphore.make(4)
      const onlySuccess = (ttl: Duration.Duration) => (exit: Exit.Exit<unknown, unknown>) =>
        Exit.isSuccess(exit) ? ttl : Duration.zero

      const get = <S extends Parameters<typeof requestJson>[0]["schema"]>(
        label: string,
        url: string,
        params: Record<string, string>,
        schema: S,
        options?: { readonly timeoutMs?: number; readonly retries?: number; readonly limiter?: Semaphore.Semaphore; readonly source?: SourceError["source"] }
      ) =>
        requestJson({
          source: options?.source ?? "meteora",
          label,
          request: HttpClientRequest.get(url).pipe(HttpClientRequest.setUrlParams(params)),
          schema,
          timeoutMs: options?.timeoutMs ?? TIMEOUT_MS,
          ...(options?.retries === undefined ? {} : { retries: options.retries })
        }).pipe((options?.limiter ?? slots).withPermits(1), Effect.provideService(HttpClient.HttpClient, http))

      const discover = ({ filter, limit, sort, timeframe = "24h" }: Query) =>
        get("Meteora Pool Discovery", `${DISCOVERY}/pools`, {
          category: "all",
          timeframe,
          page_size: String(limit),
          filter_by: `pool_type=[dlmm,dlmm_pro] && ${filter}`,
          sort_by: sort
        }, DiscoveryPage)

      const paces = (kind: PoolKind, { filter, limit, sort }: Query) =>
        get(
          kind === "dlmm" ? "Meteora DLMM" : "Meteora DLMM Pro",
          `${DATA_API[kind]}/pools`,
          { page_size: String(limit), filter_by: filter, sort_by: sort },
          DlmmPage,
          kind === "dlmm_pro" ? { timeoutMs: PRO_PACE_TIMEOUT_MS, retries: PRO_PACE_RETRIES } : undefined
        )

      const findPools = Effect.fnUntraced(function*(query: Query) {
        const [page, pace, proPace] = yield* Effect.all([
          discover(query),
          paces("dlmm", query),
          // API ini belum resmi, jadi gangguannya tidak boleh menjatuhkan seluruh daftar.
          Effect.orElseSucceed(paces("dlmm_pro", query), () => ({ data: [] }))
        ], { concurrency: 3 })
        const now = yield* Clock.currentTimeMillis
        const paceByPool = new Map([...pace.data, ...proPace.data].map((entry) => [entry.address, entry]))
        return {
          matched: page.total,
          pools: page.data.map((wire) => toPool(wire, paceByPool.get(wire.pool_address), now))
        }
      })

      const screen = Effect.fn("Meteora.screen")(({ minTvl, minVolume }: ScreenFilter) =>
        findPools({
          filter: `is_blacklisted=false && tvl>=${minTvl} && volume_24h>=${minVolume}`,
          sort: "volume_24h:desc",
          limit: MAX_PAGE_SIZE
        })
      )

      const pulses = Effect.fn("Meteora.pulses")((timeframe: Timeframe, { minTvl, minVolume }: ScreenFilter) =>
        discover({
          filter: `is_blacklisted=false && tvl>=${minTvl} && volume>=${minVolume}`,
          sort: "volume:desc",
          limit: MAX_PAGE_SIZE,
          timeframe
        }).pipe(Effect.map(({ data }) => new Map(data.map((wire) => [wire.pool_address, toWindow(wire, timeframe)]))))
      )

      const poolsOf = Effect.fn("Meteora.poolsOf")(function*(mint: Address) {
        const sides = yield* Effect.all(
          [`token_x=${mint}`, `token_y=${mint}`].map((filter) =>
            findPools({ filter, sort: "tvl:desc", limit: TOKEN_POOL_LIMIT })
          ),
          { concurrency: 2 }
        )
        return {
          matched: sides.reduce((sum, { matched }) => sum + matched, 0),
          pools: sides.flatMap(({ pools }) => pools)
        }
      })

      const poolsAt = Effect.fn("Meteora.poolsAt")((addresses: ReadonlyArray<Address>) =>
        findPools({ filter: `pool_address=[${addresses.join()}]`, sort: "tvl:desc", limit: addresses.length }).pipe(
          Effect.map(({ pools }) => pools)
        )
      )

      const candles = Effect.fn("Meteora.candles")(function*({ address, kind }: Pick<Pool, "address" | "kind">, timeframe: Timeframe) {
        if (timeframe === "1m") {
          const pool = yield* get("Meteora Pool", `${DATA_API[kind]}/pools/${address}`, {}, PoolSides)
          const first = yield* get("GeckoTerminal OHLCV", geckoMinuteUrl(address), geckoMinuteParams(MINUTE_PAGE), GeckoOhlcvPage, { source: "geckoterminal" })
          const oldest = first.data.attributes.ohlcv_list.at(-1)?.[0]
          const second = first.data.attributes.ohlcv_list.length === MINUTE_PAGE && oldest !== undefined && MINUTE_PAGES > 1
            ? yield* get("GeckoTerminal OHLCV", geckoMinuteUrl(address), geckoMinuteParams(MINUTE_PAGE, oldest), GeckoOhlcvPage, { source: "geckoterminal" })
            : null
          const quoteUsd = quoteUsdOf(first, pool.token_x, pool.token_y)
          return joinCandles([
            toMinuteCandles(first, pool.token_x.address, quoteUsd),
            second === null ? [] : toMinuteCandles(second, pool.token_x.address, quoteUsd)
          ])
        }
        const now = yield* Clock.currentTimeMillis
        const pageMs = CANDLES_PER_PAGE * CANDLE_MS[timeframe]
        const pages = yield* Effect.forEach(
          Array.from({ length: CANDLE_PAGES }, (_, i) => now - i * pageMs),
          (end) =>
            get("Meteora OHLCV", `${DATA_API[kind]}/pools/${address}/ohlcv`, ohlcvParams(timeframe, end, CANDLES_PER_PAGE), OhlcvPage),
          { concurrency: CANDLE_PAGES }
        )
        return joinCandles(pages.map(({ data }) => toCandles(data)))
      })

      const lpRecords = yield* Cache.makeWith(
        (wallet: Address) =>
          get(
            "Meteora Portfolio",
            `${DATA_API.dlmm}/portfolio/total`,
            { user: wallet },
            PortfolioTotal,
            { timeoutMs: LP_RECORD_TIMEOUT_MS, retries: LP_RECORD_RETRIES, limiter: lpSlots }
          ).pipe(
            Effect.map((total): LpRecord => ({
              closedPositions: total.totalClosedPositions,
              pnlSol: total.totalPnlSol ?? 0,
              pnlSolPct: total.totalPnlSolPctChange ?? 0,
              pnlUsd: total.totalPnlUsd
            }))
          ),
        { capacity: LP_RECORD_CAPACITY, timeToLive: onlySuccess(LP_RECORD_TTL) }
      )

      const lpRecord = Effect.fn("Meteora.lpRecord")((wallet: Address) => Cache.get(lpRecords, wallet))

      return Meteora.of({ screen, pulses, poolsOf, poolsAt, candles, lpRecord })
    })
  )

  static readonly layer = Meteora.layerWithoutHttp.pipe(Layer.provide(FetchHttpClient.layer))
}
