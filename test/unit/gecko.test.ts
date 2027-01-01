import { expect, test } from "bun:test"
import { quoteUsdOf, toMinuteCandles } from "../../src/gecko/ohlcv.ts"

const row = (timestamp: number, open: number, high: number, low: number, close: number, volume: number): [number, number, number, number, number, number] =>
  [timestamp, open, high, low, close, volume]

const page = {
  data: { attributes: { ohlcv_list: [row(2, 4, 8, 2, 5, 10), row(1, 2, 2, 2, 2, 1)] } },
  meta: { base: { address: "base" }, quote: { address: "quote" } }
}

test("candle 1 menit GeckoTerminal diurutkan dan dijadikan token Y per token X", () => {
  expect(toMinuteCandles(page, "base", 2)).toEqual([
    { openedAt: 1000, open: 2, high: 2, low: 2, close: 2, volumeUsd: 2 },
    { openedAt: 2000, open: 4, high: 8, low: 2, close: 5, volumeUsd: 20 }
  ])
  expect(toMinuteCandles(page, "quote", 2).at(-1)).toEqual({ openedAt: 2000, open: 0.25, high: 0.5, low: 0.125, close: 0.2, volumeUsd: 20 })
})

test("volume 1 menit dikali harga USD token quote", () => {
  expect(quoteUsdOf(page, { address: "base", price: 9 }, { address: "quote", price: 3 })).toBe(3)
  expect(quoteUsdOf(page, { address: "quote", price: 3 }, { address: "base", price: 9 })).toBe(3)
})
