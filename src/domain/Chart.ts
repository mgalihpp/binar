import type { Timeframe } from "./Pool.ts"

/** Lama satu candle. */
export const CANDLE_MS: Record<Timeframe, number> = {
  "5m": 5 * 60_000,
  "30m": 30 * 60_000,
  "1h": 3_600_000,
  "2h": 2 * 3_600_000,
  "4h": 4 * 3_600_000,
  "12h": 12 * 3_600_000,
  "24h": 24 * 3_600_000
}

export interface Candle {
  readonly openedAt: number
  readonly open: number
  readonly high: number
  readonly low: number
  readonly close: number
  readonly volumeUsd: number
}

/** Dari yang terlama ke yang terbaru, tanpa waktu kembar. Harganya token Y per token X, seperti di Meteora. */
export interface PoolCandles {
  readonly candles: ReadonlyArray<Candle>
}

/** Menyatukan potongan riwayat yang batasnya bisa saling tumpang tindih. */
export const joinCandles = (pages: ReadonlyArray<ReadonlyArray<Candle>>): ReadonlyArray<Candle> =>
  [...new Map(pages.flat().map((candle) => [candle.openedAt, candle])).values()].toSorted((a, b) => a.openedAt - b.openedAt)

/** Mengubah harga menjadi `quote` per `base`. Saat harga dibalik, yang tertinggi menjadi yang terendah. */
export const orientCandle = (candle: Candle, baseIsX: boolean): Candle =>
  baseIsX ? candle : { ...candle, open: 1 / candle.open, high: 1 / candle.low, low: 1 / candle.high, close: 1 / candle.close }
