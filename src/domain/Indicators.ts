import type { Candle } from "./Chart.ts"

export const BOLLINGER = { length: 20, deviations: 2 } as const
export const STOCHASTIC = { length: 5, smoothK: 5, smoothD: 5 } as const
export const SUPERTREND = { length: 10, multiplier: 3 } as const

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

export type SupertrendTrend = "up" | "down"

/** `value` adalah garis Supertrend: pita bawah saat naik, pita atas saat turun. */
export interface SupertrendPoint {
  readonly openedAt: number
  readonly value: number
  readonly trend: SupertrendTrend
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

/** Candle pertama memakai rentang high-low; sesudahnya juga memperhitungkan celah dari harga tutup sebelumnya. */
const trueRange = (candle: Candle, previousClose: number | undefined): number => {
  const range = candle.high - candle.low
  return previousClose === undefined ? range : Math.max(range, Math.abs(candle.high - previousClose), Math.abs(candle.low - previousClose))
}

/** ATR Wilder, sama seperti `ta.atr` di TradingView: rata-rata biasa dulu, lalu pemulusan Wilder. Null sebelum candle-nya cukup. */
const wilderAtr = (candles: ReadonlyArray<Candle>, length: number): ReadonlyArray<number | null> => {
  const atrs: Array<number | null> = []
  let sum = 0
  let atr: number | null = null
  for (let i = 0; i < candles.length; i++) {
    const range = trueRange(candles[i]!, i === 0 ? undefined : candles[i - 1]!.close)
    if (i < length) sum += range
    if (i === length - 1) atr = sum / length
    else if (i >= length && atr !== null) atr = (atr * (length - 1) + range) / length
    atrs.push(i < length - 1 ? null : atr)
  }
  return atrs
}

export const supertrend = (candles: ReadonlyArray<Candle>): ReadonlyArray<SupertrendPoint> => {
  const atrs = wilderAtr(candles, SUPERTREND.length)
  const points: Array<SupertrendPoint> = []
  let previousUpper: number | null = null
  let previousLower: number | null = null
  let previousTrend: SupertrendTrend | null = null

  for (let i = 0; i < candles.length; i++) {
    const atr = atrs[i]
    const candle = candles[i]!
    if (atr === null || atr === undefined) continue

    const middle = (candle.high + candle.low) / 2
    let upper = middle + SUPERTREND.multiplier * atr
    let lower = middle - SUPERTREND.multiplier * atr
    const previousClose = candles[i - 1]?.close
    // Pita hanya boleh merapat ke harga, kecuali harga tutup sebelumnya sudah menembusnya.
    if (previousUpper !== null && previousLower !== null && previousClose !== undefined) {
      upper = upper < previousUpper || previousClose > previousUpper ? upper : previousUpper
      lower = lower > previousLower || previousClose < previousLower ? lower : previousLower
    }

    const trend: SupertrendTrend =
      previousTrend === null ? "down"
      : previousTrend === "down" ? (candle.close > upper ? "up" : "down")
      : candle.close < lower ? "down" : "up"
    points.push({ openedAt: candle.openedAt, value: trend === "up" ? lower : upper, trend })
    previousUpper = upper
    previousLower = lower
    previousTrend = trend
  }
  return points
}
