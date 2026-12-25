import { expect, test } from "bun:test"
import { assessPool, type PoolAssessment } from "../../src/domain/Assessment.ts"
import { type Direction, type SortKey, sortPools } from "../../src/web/ui/poolSort.ts"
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
