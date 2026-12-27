import { expect, test } from "bun:test"
import { assessPool } from "../../src/domain/Assessment.ts"
import { rankHeatmap } from "../../src/web/ui/heatmap.ts"
import { capturedAt, pools } from "./fixtures.ts"

const base = assessPool({ pool: pools.solUsdc, mints: [], verification: { kind: "verified", slot: 1, priceGapPct: 0 }, now: capturedAt })
const row = (name: string, fee: number, tvl = 100) => ({ ...base, pool: { ...base.pool, name, tvl, day: { ...base.pool.day, feeTvlPct: fee } } })

test("heatmap mengurutkan APR dan menaruh data yang tidak tersedia di akhir", () => {
  const result = rankHeatmap([row("missing", 1, 0), row("low", .1), row("high", 2), row("same", 2), row("invalid", NaN)], "apr")
  expect(result.map(({ assessment }) => assessment.pool.name)).toEqual(["high", "same", "low", "missing", "invalid"])
  expect(result.map(({ value }) => value)).toEqual([730, 730, 36.5, null, null])
  expect(result.map(({ strength }) => strength)).toEqual([1, 1, 0, null, null])
})

test("hasil LP negatif tetap berada di bawah hasil positif", () => {
  const result = rankHeatmap([{ ...base, estimate: null }, { ...base, estimate: { feePct: 0, valueChangePct: -2, divergencePct: -2, netPct: -2, rangeLow: 1, rangeHigh: 2 } }], "returns")
  expect(result.map(({ value }) => value)).toEqual([-2, null])
})
