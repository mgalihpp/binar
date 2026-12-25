import { expect, test } from "bun:test"
import type { Candle } from "../../src/domain/Chart.ts"
import { bollinger, stochastic } from "../../src/domain/Indicators.ts"

const flat = (openedAt: number, close: number): Candle => ({ openedAt, open: close, high: close, low: close, close, volumeUsd: 1 })

test("Bollinger memakai 20 harga tutup dan 2 standar deviasi populasi", () => {
  const candles = Array.from({ length: 21 }, (_, i) => flat(i, i % 2 === 0 ? 9 : 11))
  expect(bollinger(candles.slice(0, 19))).toEqual([])
  expect(bollinger(candles)).toEqual([
    { openedAt: 19, upper: 12, middle: 10, lower: 8 },
    { openedAt: 20, upper: 12, middle: 10, lower: 8 }
  ])
})

test("stokastik 5, 5, 5: %K mulai di candle ke-9 dan %D di candle ke-13", () => {
  // Rentangnya selalu 0 sampai 100, jadi posisi tiap candle sama dengan harga tutupnya.
  const candles = Array.from({ length: 14 }, (_, i): Candle => ({ ...flat(i, i * 5), low: 0, high: 100 }))
  expect(stochastic(candles.slice(0, 8))).toEqual([])
  expect(stochastic(candles)).toEqual([
    { openedAt: 8, k: 30, d: null },
    { openedAt: 9, k: 35, d: null },
    { openedAt: 10, k: 40, d: null },
    { openedAt: 11, k: 45, d: null },
    { openedAt: 12, k: 50, d: 40 },
    { openedAt: 13, k: 55, d: 45 }
  ])
})

test("stokastik membaca rentang dari 5 candle terakhir saja", () => {
  const spike = { ...flat(0, 50), low: 0, high: 1000 }
  const rest = Array.from({ length: 10 }, (_, i): Candle => ({ ...flat(i + 1, 75), low: 50, high: 100 }))
  expect(stochastic([spike, ...rest]).at(-1)?.k).toBe(50)
})

test("harga yang tidak bergerak memberi stokastik 50, bukan NaN", () => {
  expect(stochastic(Array.from({ length: 13 }, (_, i) => flat(i, 3))).at(-1)).toEqual({ openedAt: 12, k: 50, d: 50 })
})
