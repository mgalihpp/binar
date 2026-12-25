import type { Candle } from "./Chart.ts"

export const BOLLINGER = { length: 20, deviations: 2 } as const
export const STOCHASTIC = { length: 5, smoothK: 5, smoothD: 5 } as const

export interface BollingerPoint {
  readonly openedAt: number
  readonly upper: number
  readonly middle: number
  readonly lower: number
}

/** `k` dan `d` antara 0 dan 100. `d` null selama candle-nya belum cukup. */
export interface StochasticPoint {
  readonly openedAt: number
  readonly k: number
  readonly d: number | null
}

const mean = (values: ReadonlyArray<number>): number => values.reduce((sum, value) => sum + value, 0) / values.length

/** Hasil `summarize` untuk tiap `length` nilai berurutan. Hasil pertama milik nilai ke-`length`. */
const rolling = <A, B>(values: ReadonlyArray<A>, length: number, summarize: (window: ReadonlyArray<A>) => B): ReadonlyArray<B> =>
  Array.from({ length: Math.max(0, values.length - length + 1) }, (_, start) => summarize(values.slice(start, start + length)))

export const bollinger = (candles: ReadonlyArray<Candle>): ReadonlyArray<BollingerPoint> =>
  rolling(candles, BOLLINGER.length, (window) => {
    const closes = window.map(({ close }) => close)
    const middle = mean(closes)
    const reach = BOLLINGER.deviations * Math.sqrt(mean(closes.map((close) => (close - middle) ** 2)))
    return { openedAt: window.at(-1)!.openedAt, upper: middle + reach, middle, lower: middle - reach }
  })

/** Posisi harga tutup di antara harga terendah dan tertinggi. Harga yang tidak bergerak dianggap di tengah. */
const closePosition = (window: ReadonlyArray<Candle>): number => {
  const low = Math.min(...window.map((candle) => candle.low))
  const high = Math.max(...window.map((candle) => candle.high))
  return high === low ? 50 : ((window.at(-1)!.close - low) / (high - low)) * 100
}

export const stochastic = (candles: ReadonlyArray<Candle>): ReadonlyArray<StochasticPoint> => {
  const ks = rolling(rolling(candles, STOCHASTIC.length, closePosition), STOCHASTIC.smoothK, mean)
  const ds = rolling(ks, STOCHASTIC.smoothD, mean)
  const skipped = candles.length - ks.length
  return ks.map((k, i) => ({ openedAt: candles[skipped + i]!.openedAt, k, d: ds[i - STOCHASTIC.smoothD + 1] ?? null }))
}
