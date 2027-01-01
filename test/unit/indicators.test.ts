import { expect, test } from "bun:test"
import type { Candle } from "../../src/domain/Chart.ts"
import { bollinger, stochastic, supertrend } from "../../src/domain/Indicators.ts"

const flat = (openedAt: number, close: number): Candle => ({ openedAt, open: close, high: close, low: close, close, volumeUsd: 1 })
const bar = (openedAt: number, high: number, low: number, close: number): Candle => ({ openedAt, open: close, high, low, close, volumeUsd: 1 })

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

test("Supertrend mulai di candle ke-10 dengan ATR 10 dan pengali 3", () => {
  const candles = Array.from({ length: 10 }, (_, i) => bar(i, 12, 8, 10))
  expect(supertrend(candles.slice(0, 9))).toEqual([])
  expect(supertrend(candles)).toEqual([{ openedAt: 9, value: 22, trend: "down" }])
})

test("Supertrend berbalik naik saat harga tutup menembus pita atas", () => {
  const range = Array.from({ length: 10 }, (_, i) => bar(i, 12, 8, 10))
  expect(supertrend([...range, bar(10, 24, 10, 23)]).at(-1)).toEqual({ openedAt: 10, value: 2, trend: "up" })
})

test("Supertrend berbalik turun saat harga tutup menembus pita bawah", () => {
  const range = Array.from({ length: 10 }, (_, i) => bar(i, 12, 8, 10))
  const up = [...range, bar(10, 24, 10, 23)]
  expect(supertrend([...up, bar(11, 3, 0, 1)]).at(-1)).toEqual({ openedAt: 11, value: 21.9, trend: "down" })
})

test("harga yang tidak bergerak menaruh Supertrend di harga itu, bukan NaN", () => {
  expect(supertrend(Array.from({ length: 10 }, (_, i) => flat(i, 3))).at(-1)).toEqual({ openedAt: 9, value: 3, trend: "down" })
})
