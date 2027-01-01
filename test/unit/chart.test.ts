import { expect, test } from "bun:test"
import { acceptsLivePrice, applyLivePrice, type Candle, closesAt, joinCandles, keepsLiveTick, orientCandle, repairCandles, tweenCandle, yPerXFromUsd } from "../../src/domain/Chart.ts"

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

test("trade baru memperbarui candle yang sedang berjalan, termasuk 5 menit", () => {
  const first: Candle = { openedAt: 60_000, open: 2, high: 2, low: 2, close: 2, volumeUsd: 10 }
  expect(applyLivePrice([first], "1m", 90_000, 3)).toEqual([{ openedAt: 60_000, open: 2, high: 3, low: 2, close: 3, volumeUsd: 10 }])
  expect(applyLivePrice([first], "1m", 120_000, 1.5)).toEqual([
    first,
    { openedAt: 120_000, open: 1.5, high: 1.5, low: 1.5, close: 1.5, volumeUsd: 0 }
  ])
  expect(applyLivePrice([first], "1m", 30_000, 9)).toEqual([first])
  const five: Candle = { openedAt: 300_000, open: 4, high: 5, low: 3, close: 4, volumeUsd: 20 }
  expect(applyLivePrice([five], "5m", 480_000, 6)).toEqual([{ openedAt: 300_000, open: 4, high: 6, low: 3, close: 6, volumeUsd: 20 }])
  expect(applyLivePrice([], "5m", 480_000, 6)).toEqual([])
})

test("volume trade live menambah candle yang sedang berjalan dan candle baru", () => {
  const first: Candle = { openedAt: 60_000, open: 2, high: 2, low: 2, close: 2, volumeUsd: 10 }
  expect(applyLivePrice([first], "1m", 90_000, 3, 25)).toEqual([{ openedAt: 60_000, open: 2, high: 3, low: 2, close: 3, volumeUsd: 35 }])
  expect(applyLivePrice([first], "1m", 120_000, 1.5, 40)).toEqual([
    first,
    { openedAt: 120_000, open: 1.5, high: 1.5, low: 1.5, close: 1.5, volumeUsd: 40 }
  ])
  expect(applyLivePrice([first], "1m", 90_000, 3, Number.NaN).at(-1)?.volumeUsd).toBe(10)
  expect(applyLivePrice([first], "1m", 90_000, 3, -5).at(-1)?.volumeUsd).toBe(10)
})

test("close Jupiter yang melonjak lalu candle berikutnya ikut tinggi dikembalikan ke harga sekitarnya", () => {
  const at = (openedAt: number, open: number, high: number, low: number, close: number): Candle =>
    ({ openedAt, open, high, low, close, volumeUsd: 1 })
  expect(repairCandles([
    at(1, 0.9, 0.91, 0.89, 0.9),
    at(2, 0.9, 0.91, 0.9, 22646),
    at(3, 22646, 22646, 0.9, 0.9),
    at(4, 0.9, 0.91, 0.89, 0.9)
  ]).map(({ open, high, low, close }) => ({ open, high, low, close }))).toEqual([
    { open: 0.9, high: 0.91, low: 0.89, close: 0.9 },
    { open: 0.9, high: 0.91, low: 0.9, close: 0.9 },
    { open: 0.9, high: 0.9, low: 0.9, close: 0.9 },
    { open: 0.9, high: 0.91, low: 0.89, close: 0.9 }
  ])
})

test("kenaikan yang bertahan di candle berikutnya tidak dianggap data rusak", () => {
  const at = (openedAt: number, close: number): Candle =>
    ({ openedAt, open: close, high: close, low: close, close, volumeUsd: 1 })
  expect(repairCandles([at(1, 1), at(2, 30), at(3, 31)]).map(({ close }) => close)).toEqual([1, 30, 31])
})

test("harga live yang melonjak jauh dari candle terakhir diabaikan", () => {
  const first: Candle = { openedAt: 60_000, open: 2, high: 2, low: 2, close: 2, volumeUsd: 10 }
  expect(applyLivePrice([first], "1m", 90_000, 2000)).toEqual([first])
})

test("harga live yang meleset jauh dari rentang candle belakangan diabaikan", () => {
  const quiet = (openedAt: number): Candle => ({ openedAt, open: 60.6, high: 60.62, low: 60.58, close: 60.6, volumeUsd: 10 })
  const recent = [quiet(1), quiet(2), quiet(3)]
  expect(acceptsLivePrice(recent, 60.7)).toBe(true)
  expect(acceptsLivePrice(recent, 40.8)).toBe(false)
  expect(acceptsLivePrice(recent, 53)).toBe(false)
})

test("tick live yang wick-nya meleset dibuang supaya poll mengembalikan candle", () => {
  const quiet = (openedAt: number, low = 60.58): Candle => ({ openedAt, open: 60.6, high: 60.62, low, close: 60.6, volumeUsd: 10 })
  const polled = quiet(3)
  const recent = [quiet(1), quiet(2), polled]
  expect(keepsLiveTick({ ...polled, low: 40.8, close: 60.6 }, polled, recent)).toBe(false)
  expect(keepsLiveTick({ ...polled, high: 60.7, close: 60.68 }, polled, recent)).toBe(true)
})

test("candle bergerak di antara nilai lama dan baru tanpa menembus open atau close", () => {
  const from: Candle = { openedAt: 60_000, open: 4, high: 5, low: 3, close: 4, volumeUsd: 10 }
  const to: Candle = { openedAt: 60_000, open: 4, high: 7, low: 2, close: 6, volumeUsd: 30 }
  expect(tweenCandle(from, to, 0)).toEqual(from)
  expect(tweenCandle(from, to, 1)).toEqual(to)
  expect(tweenCandle(from, to, 0.5)).toEqual({ openedAt: 60_000, open: 4, high: 6, low: 2.5, close: 5, volumeUsd: 20 })
})
