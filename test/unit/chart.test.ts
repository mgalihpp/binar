import { expect, test } from "bun:test"
import { applyMinutePrice, type Candle, closesAt, joinCandles, orientCandle, yPerXFromUsd } from "../../src/domain/Chart.ts"

const candle: Candle = { openedAt: 1, open: 4, high: 8, low: 2, close: 5, volumeUsd: 10 }

test("harga yang dibalik menukar tertinggi dan terendah, volumenya tetap", () => {
  expect(orientCandle(candle, false)).toEqual({ openedAt: 1, open: 0.25, high: 0.5, low: 0.125, close: 0.2, volumeUsd: 10 })
  expect(orientCandle(candle, true)).toEqual(candle)
})

test("potongan riwayat menjadi satu urutan waktu tanpa candle kembar", () => {
  const at = (openedAt: number): Candle => ({ ...candle, openedAt })
  expect(joinCandles([[at(3), at(4)], [at(1), at(2), at(3)], []]).map(({ openedAt }) => openedAt)).toEqual([1, 2, 3, 4])
})

test("harga acuan mengikuti waktu candle dan mengisi waktu yang bolong dengan harga sebelumnya", () => {
  const at = (openedAt: number, close = 5): Candle => ({ ...candle, openedAt, close })
  const sol = [at(1, 100), at(2, 110), at(4, 130)]
  expect(closesAt([at(2), at(3), at(4), at(5)], sol)).toEqual([110, 110, 130, 130])
  expect(closesAt([at(1)], [])).toBeNull()
})

test("harga USD base dan quote dijadikan token Y per token X", () => {
  expect(yPerXFromUsd(0.00036, 60, true)).toBe(0.000006)
  expect(yPerXFromUsd(0.00036, 60, false)).toBe(60 / 0.00036)
  expect(yPerXFromUsd(0, 60, true)).toBeNull()
})

test("trade baru memperbarui candle 1 menit yang sedang berjalan", () => {
  const first: Candle = { openedAt: 60_000, open: 2, high: 2, low: 2, close: 2, volumeUsd: 10 }
  expect(applyMinutePrice([first], 90_000, 3)).toEqual([{ openedAt: 60_000, open: 2, high: 3, low: 2, close: 3, volumeUsd: 10 }])
  expect(applyMinutePrice([first], 120_000, 1.5)).toEqual([
    first,
    { openedAt: 120_000, open: 1.5, high: 1.5, low: 1.5, close: 1.5, volumeUsd: 0 }
  ])
  expect(applyMinutePrice([first], 30_000, 9)).toEqual([first])
})
