import { expect, test } from "bun:test"
import { assessPool, type PoolAssessment } from "../../src/domain/Assessment.ts"
import type { RadarHit } from "../../src/domain/Radar.ts"
import { applyRadarFilters, NO_FILTERS } from "../../src/web/ui/poolFilters.ts"
import { type Direction, type SortKey, sortHits, sortPools } from "../../src/web/ui/poolSort.ts"
import { capturedAt, pools } from "./fixtures.ts"

const base = assessPool({ pool: pools.solUsdc, mints: [], verification: { kind: "verified", slot: 1, priceGapPct: 0 }, now: capturedAt })
const row = (name: string, tvl: number, priceTrend: ReadonlyArray<number>): PoolAssessment => ({
  ...base,
  pool: { ...pools.solUsdc, name, tvl, day: { ...pools.solUsdc.day, priceTrend } }
})
const rows = [row("B", 10, []), row("C", 30, [1, 2]), row("A", 20, [2, 1]), row("D", 20, [1, 1])]
const names = (key: SortKey, direction: Direction) => sortPools(rows, key, direction).map(({ pool }) => pool.name).join("")

test("urutan naik dan turun, nilai sama tetap memakai urutan asal", () => {
  expect(names("tvl", "asc")).toBe("BADC")
  expect(names("tvl", "desc")).toBe("CADB")
  expect(names("name", "asc")).toBe("ABCD")
  expect(names("name", "desc")).toBe("DCBA")
})

test("pool tanpa data harga selalu di urutan terakhir", () => {
  expect(names("price", "asc")).toBe("ADCB")
  expect(names("price", "desc")).toBe("CDAB")
})

const hit = (name: string, volume: number, fee: number): RadarHit => ({
  assessment: row(name, 100, []),
  pulse: { ...pools.solUsdc.day, timeframe: "30m", volume, fee },
  signals: []
})
const hits = [hit("B", 500, 1), hit("C", 100, 9), hit("A", 900, 5)]
const hitNames = (list: ReadonlyArray<RadarHit>) => list.map(({ assessment }) => assessment.pool.name).join("")

test("radar diurutkan menurut 30 menit terakhir, dan urutan sinyal memakai urutan asal", () => {
  expect(hitNames(sortHits(hits, "volume", "desc"))).toBe("ABC")
  expect(hitNames(sortHits(hits, "fee", "desc"))).toBe("CAB")
  expect(hitNames(sortHits(hits, "signal", "desc"))).toBe("BCA")
  expect(hitNames(sortHits(hits, "signal", "asc"))).toBe("ACB")
})

test("filter radar menggabungkan rentang 30 menit dengan filter pool", () => {
  const filtered = (ranges: (typeof NO_FILTERS)["ranges"]) => hitNames(applyRadarFilters(hits, { ...NO_FILTERS, ranges }, capturedAt))
  expect(filtered({ pulseVolume: { min: "500", max: "" } })).toBe("BA")
  expect(filtered({ pulseVolume: { min: "500", max: "" }, pulseFee: { min: "2", max: "" } })).toBe("A")
  expect(filtered({ tvl: { min: "101", max: "" } })).toBe("")
  expect(hitNames(applyRadarFilters(hits, { ...NO_FILTERS, isBestPerToken: true }, capturedAt))).toBe("B")
})
