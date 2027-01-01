import { Schema } from "effect"
import { type Candle, orientCandle } from "../domain/Chart.ts"

/** Meteora tidak menyediakan candle 1 menit, jadi yang itu diambil dari GeckoTerminal. */
export const GECKO_API = "https://api.geckoterminal.com/api/v2"

const OhlcvRow = Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number, Schema.Number, Schema.Number])

export const GeckoOhlcvPage = Schema.Struct({
  data: Schema.Struct({
    attributes: Schema.Struct({
      ohlcv_list: Schema.Array(OhlcvRow)
    })
  }),
  meta: Schema.Struct({
    base: Schema.Struct({ address: Schema.String }),
    quote: Schema.Struct({ address: Schema.String })
  })
})
export type GeckoOhlcvPage = typeof GeckoOhlcvPage.Type

export const geckoMinuteUrl = (pool: string): string => `${GECKO_API}/networks/solana/pools/${pool}/ohlcv/minute`

export const geckoMinuteParams = (limit: number, before?: number) => ({
  aggregate: "1",
  limit: String(limit),
  currency: "token",
  include_empty_intervals: "true",
  ...(before === undefined ? {} : { before_timestamp: String(before) })
})

/** GeckoTerminal mengurutkan dari yang terbaru. Harganya dijadikan token Y per token X, sama seperti candle Meteora. */
export const toMinuteCandles = (page: GeckoOhlcvPage, tokenX: string, quoteUsd: number): ReadonlyArray<Candle> =>
  page.data.attributes.ohlcv_list
    .flatMap(([timestamp, open, high, low, close, volume]) => {
      if (low <= 0) return []
      const candle: Candle = { openedAt: timestamp * 1000, open, high, low, close, volumeUsd: volume * quoteUsd }
      return [page.meta.base.address === tokenX ? candle : orientCandle(candle, false)]
    })
    .toSorted((a, b) => a.openedAt - b.openedAt)

export const quoteUsdOf = (page: GeckoOhlcvPage, tokenX: { readonly address: string; readonly price: number }, tokenY: { readonly address: string; readonly price: number }): number =>
  page.meta.quote.address === tokenX.address ? tokenX.price : tokenY.price

const isRow = (row: unknown): row is [number, number, number, number, number, number] =>
  Array.isArray(row) && row.length === 6 && row.every((value) => typeof value === "number")

const addressOf = (side: unknown): string | null => {
  if (typeof side !== "object" || side === null || !("address" in side) || typeof side.address !== "string") return null
  return side.address
}

/** Jawaban GeckoTerminal di browser, tanpa Effect. Null bila bentuknya berubah. */
export const readMinutePage = (body: unknown): GeckoOhlcvPage | null => {
  if (typeof body !== "object" || body === null || !("data" in body) || !("meta" in body)) return null
  const data = body.data
  const meta = body.meta
  if (typeof data !== "object" || data === null || !("attributes" in data)) return null
  const attributes = data.attributes
  if (typeof attributes !== "object" || attributes === null || !("ohlcv_list" in attributes) || !Array.isArray(attributes.ohlcv_list)) return null
  if (typeof meta !== "object" || meta === null || !("base" in meta) || !("quote" in meta)) return null
  const base = addressOf(meta.base)
  const quote = addressOf(meta.quote)
  if (!attributes.ohlcv_list.every(isRow) || base === null || quote === null) return null
  return { data: { attributes: { ohlcv_list: attributes.ohlcv_list } }, meta: { base: { address: base }, quote: { address: quote } } }
}
