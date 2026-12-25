import type { Address } from "@solana/addresses"
import { Clock, Context, Effect, Layer, Semaphore } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { CANDLE_MS, joinCandles, type PoolCandles } from "../domain/Chart.ts"
import type { SourceError } from "../domain/Errors.ts"
import type { Pool, PoolWindow, Timeframe } from "../domain/Pool.ts"
import type { ScreenFilter } from "../domain/Report.ts"
import type { LpRecord } from "../domain/Wallet.ts"
import { requestJson } from "../http.ts"
import { toPool, toWindow } from "./toPool.ts"
import { DiscoveryPage, DlmmPage, OhlcvPage, PortfolioTotal } from "./Wire.ts"

const DISCOVERY = "https://pool-discovery-api.datapi.meteora.ag"
const DLMM = "https://dlmm.datapi.meteora.ag"
const MAX_PAGE_SIZE = 1000
const TOKEN_POOL_LIMIT = 50
const TIMEOUT_MS = 15_000
/** Meteora menolak rentang yang lebih panjang dari ini, jadi riwayat diambil per potongan. */
const CANDLES_PER_PAGE = 96
const CANDLE_PAGES = 4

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
  readonly pool: (address: Address) => Effect.Effect<Pool | null, SourceError>
  readonly candles: (pool: Address, timeframe: Timeframe) => Effect.Effect<PoolCandles, SourceError>
  readonly lpRecord: (wallet: Address) => Effect.Effect<LpRecord, SourceError>
}>()("binar/meteora/Meteora") {
  static readonly layer = Layer.effect(
    Meteora,
    Effect.gen(function*() {
      const http = yield* HttpClient.HttpClient
      const slots = yield* Semaphore.make(8)

      const get = <S extends Parameters<typeof requestJson>[0]["schema"]>(
        label: string,
        url: string,
        params: Record<string, string>,
        schema: S
      ) =>
        requestJson({
          source: "meteora",
          label,
          request: HttpClientRequest.get(url).pipe(HttpClientRequest.setUrlParams(params)),
          schema,
          timeoutMs: TIMEOUT_MS
        }).pipe(slots.withPermits(1), Effect.provideService(HttpClient.HttpClient, http))

      const discover = ({ filter, limit, sort, timeframe = "24h" }: Query) =>
        get("Meteora Pool Discovery", `${DISCOVERY}/pools`, {
          category: "all",
          timeframe,
          page_size: String(limit),
          filter_by: `pool_type=dlmm && ${filter}`,
          sort_by: sort
        }, DiscoveryPage)

      const paces = ({ filter, limit, sort }: Query) =>
        get("Meteora DLMM", `${DLMM}/pools`, {
          page_size: String(limit),
          filter_by: filter,
          sort_by: sort
        }, DlmmPage)

      const findPools = Effect.fnUntraced(function*(query: Query) {
        const [page, pace] = yield* Effect.all([discover(query), paces(query)], { concurrency: 2 })
        const now = yield* Clock.currentTimeMillis
        const paceByPool = new Map(pace.data.map((entry) => [entry.address, entry]))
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

      const pool = Effect.fn("Meteora.pool")((address: Address) =>
        findPools({ filter: `pool_address=${address}`, sort: "tvl:desc", limit: 1 }).pipe(
          Effect.map(({ pools }) => pools[0] ?? null)
        )
      )

      const candles = Effect.fn("Meteora.candles")(function*(pool: Address, timeframe: Timeframe) {
        const now = yield* Clock.currentTimeMillis
        const pageMs = CANDLES_PER_PAGE * CANDLE_MS[timeframe]
        const pages = yield* Effect.forEach(
          Array.from({ length: CANDLE_PAGES }, (_, i) => now - i * pageMs),
          (end) =>
            get("Meteora OHLCV", `${DLMM}/pools/${pool}/ohlcv`, {
              timeframe,
              start_time: String(Math.floor((end - pageMs) / 1000)),
              end_time: String(Math.floor(end / 1000))
            }, OhlcvPage),
          { concurrency: CANDLE_PAGES }
        )
        return {
          candles: joinCandles(pages.map(({ data }) =>
            data
              .filter(({ low }) => low > 0)
              .map(({ close, high, low, open, timestamp, volume }) => ({ openedAt: timestamp * 1000, open, high, low, close, volumeUsd: volume }))
          ))
        }
      })

      const lpRecord = Effect.fn("Meteora.lpRecord")((wallet: Address) =>
        get("Meteora Portfolio", `${DLMM}/portfolio/total`, { user: wallet }, PortfolioTotal).pipe(
          Effect.map((total): LpRecord => ({
            closedPositions: total.totalClosedPositions,
            pnlSol: total.totalPnlSol ?? 0,
            pnlSolPct: total.totalPnlSolPctChange ?? 0,
            pnlUsd: total.totalPnlUsd
          }))
        )
      )

      return Meteora.of({ screen, pulses, poolsOf, pool, candles, lpRecord })
    })
  ).pipe(Layer.provide(FetchHttpClient.layer))
}
