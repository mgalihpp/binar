import { Schema } from "effect"
import { type Candle, repairCandles } from "../domain/Chart.ts"

/** Chart 1 menit Jupiter, sama seperti yang dipakai web Jupiter. `to` wajib milidetik. */
export const JUPITER_CHARTS = "https://datapi.jup.ag/v2/charts"

const UsdCandle = Schema.Struct({
  time: Schema.Number,
  open: Schema.Number,
  high: Schema.Number,
  low: Schema.Number,
  close: Schema.Number,
  volume: Schema.Number
})
export type UsdCandle = typeof UsdCandle.Type

export const JupiterChart = Schema.Struct({
  candles: Schema.Array(UsdCandle)
})
export type JupiterChart = typeof JupiterChart.Type

export const jupiterMinuteUrl = (mint: string): string => `${JUPITER_CHARTS}/${mint}`

export const jupiterMinuteParams = (count: number, toMs: number) => ({
  interval: "1_MINUTE",
  to: String(toMs),
  candles: String(count),
  type: "price",
  quote: "usd"
})

const ratio = (numer: number, denom: number): number | null =>
  denom > 0 && numer > 0 ? numer / denom : null

/**
 * Harga pool adalah token Y per token X. Jupiter hanya memberi harga USD tiap mint,
 * jadi tiap candle dibagi harga USD token Y pada menit yang sama.
 */
export const toMinuteCandles = (tokenX: JupiterChart, tokenY: JupiterChart): ReadonlyArray<Candle> => {
  const quoteAt = new Map(tokenY.candles.map((candle) => [candle.time, candle]))
  let lastQuote: UsdCandle | undefined
  const converted = tokenX.candles
    .toSorted((a, b) => a.time - b.time)
    .flatMap((base) => {
      const quote = quoteAt.get(base.time) ?? lastQuote
      if (quote === undefined) return []
      lastQuote = quote
      const open = ratio(base.open, quote.open)
      const close = ratio(base.close, quote.close)
      const high = ratio(base.high, quote.low)
      const low = ratio(base.low, quote.high)
      if (open === null || close === null || high === null || low === null) return []
      return [{
        openedAt: base.time * 1000,
        open,
        high: Math.max(open, close, high),
        low: Math.min(open, close, low),
        close,
        volumeUsd: base.volume
      }]
    })
  return repairCandles(converted)
}

const isUsdCandle = (value: unknown): value is UsdCandle => {
  if (typeof value !== "object" || value === null) return false
  if (!("time" in value) || !("open" in value) || !("high" in value) || !("low" in value) || !("close" in value) || !("volume" in value)) return false
  return [value.time, value.open, value.high, value.low, value.close, value.volume].every((field) => typeof field === "number")
}

/** Jawaban chart Jupiter di browser. Null bila bentuknya berubah. */
export const readJupiterChart = (body: unknown): JupiterChart | null => {
  if (typeof body !== "object" || body === null || !("candles" in body) || !Array.isArray(body.candles)) return null
  if (!body.candles.every(isUsdCandle)) return null
  return { candles: body.candles }
}
