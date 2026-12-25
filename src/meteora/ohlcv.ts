import { type Candle, CANDLE_MS } from "../domain/Chart.ts"
import type { PoolKind, Timeframe } from "../domain/Pool.ts"

/** API DLMM Pro sudah dipakai web Meteora tapi belum ada di dokumentasinya. */
export const DATA_API: Record<PoolKind, string> = {
  dlmm: "https://dlmm.datapi.meteora.ag",
  dlmm_pro: "https://dlmm-pro.datapi.meteora.ag"
}

interface WireCandle {
  readonly timestamp: number
  readonly open: number
  readonly high: number
  readonly low: number
  readonly close: number
  readonly volume: number
}

export const toCandles = (data: ReadonlyArray<WireCandle>): ReadonlyArray<Candle> =>
  data
    .filter(({ low }) => low > 0)
    .map(({ close, high, low, open, timestamp, volume }) => ({ openedAt: timestamp * 1000, open, high, low, close, volumeUsd: volume }))

/** Berakhir di `end` dan memuat `count` candle. */
export const ohlcvParams = (timeframe: Timeframe, end: number, count: number) => ({
  timeframe,
  start_time: String(Math.floor((end - count * CANDLE_MS[timeframe]) / 1000)),
  end_time: String(Math.floor(end / 1000))
})
