import { expect, test } from "bun:test"
import { type Candle, joinCandles, orientCandle } from "../../src/domain/Chart.ts"

const candle: Candle = { openedAt: 1, open: 4, high: 8, low: 2, close: 5, volumeUsd: 10 }

test("harga yang dibalik menukar tertinggi dan terendah, volumenya tetap", () => {
  expect(orientCandle(candle, false)).toEqual({ openedAt: 1, open: 0.25, high: 0.5, low: 0.125, close: 0.2, volumeUsd: 10 })
  expect(orientCandle(candle, true)).toEqual(candle)
})

test("potongan riwayat menjadi satu urutan waktu tanpa candle kembar", () => {
  const at = (openedAt: number): Candle => ({ ...candle, openedAt })
  expect(joinCandles([[at(3), at(4)], [at(1), at(2), at(3)], []]).map(({ openedAt }) => openedAt)).toEqual([1, 2, 3, 4])
})
