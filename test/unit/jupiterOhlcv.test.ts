import { expect, test } from "bun:test"
import { readJupiterChart, toMinuteCandles } from "../../src/jupiter/ohlcv.ts"

const usd = (time: number, open: number, high: number, low: number, close: number, volume: number) =>
  ({ time, open, high, low, close, volume })

test("candle 1 menit Jupiter dijadikan token Y per token X", () => {
  expect(toMinuteCandles(
    { candles: [usd(2, 4, 8, 2, 6, 10), usd(1, 2, 2, 2, 2, 1)] },
    { candles: [usd(2, 2, 2, 2, 2, 5), usd(1, 1, 1, 1, 1, 5)] }
  )).toEqual([
    { openedAt: 1000, open: 2, high: 2, low: 2, close: 2, volumeUsd: 1 },
    { openedAt: 2000, open: 2, high: 4, low: 1, close: 3, volumeUsd: 10 }
  ])
})

test("menit yang quote-nya bolong memakai harga quote sebelumnya", () => {
  expect(toMinuteCandles(
    { candles: [usd(1, 10, 10, 10, 10, 1), usd(2, 12, 12, 12, 12, 1)] },
    { candles: [usd(1, 2, 2, 2, 2, 1)] }
  ).map(({ close, openedAt }) => ({ close, openedAt }))).toEqual([
    { openedAt: 1000, close: 5 },
    { openedAt: 2000, close: 6 }
  ])
})

test("jawaban chart Jupiter yang bentuknya berubah ditolak", () => {
  expect(readJupiterChart({ candles: [usd(1, 1, 1, 1, 1, 1)] })).toEqual({ candles: [usd(1, 1, 1, 1, 1, 1)] })
  expect(readJupiterChart({ candles: [{ time: 1 }] })).toBeNull()
  expect(readJupiterChart({})).toBeNull()
})
