import { expect, test } from "bun:test"
import { assessPool, type PoolAssessment } from "../../src/domain/Assessment.ts"
import type { RadarHit } from "../../src/domain/Radar.ts"
import { applyRadarFilters, NO_FILTERS } from "../../src/web/ui/poolFilters.ts"
import { cycleSort, type Direction, flipSort, parseSorting, type SortKey, sortHits, type Sorting, sortPools, toggleSort } from "../../src/web/ui/poolSort.ts"
import { capturedAt, pools } from "./fixtures.ts"

const base = assessPool({ pool: pools.solUsdc, mints: [], verification: { kind: "verified", slot: 1, priceGapPct: 0 }, now: capturedAt })
const row = (name: string, tvl: number, priceTrend: ReadonlyArray<number>): PoolAssessment => ({
  ...base,
  pool: { ...pools.solUsdc, name, tvl, day: { ...pools.solUsdc.day, priceTrend } }
})
const rows = [row("B", 10, []), row("C", 30, [1, 2]), row("A", 20, [2, 1]), row("D", 20, [1, 1])]
const names = (key: SortKey, direction: Direction) => sortPools(rows, { [key]: direction }).map(({ pool }) => pool.name).join("")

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

test("radar diurutkan menurut 30 menit terakhir, dan tanpa kriteria memakai urutan asal", () => {
  expect(hitNames(sortHits(hits, { volume: "desc" }))).toBe("ABC")
  expect(hitNames(sortHits(hits, { fee: "desc" }))).toBe("CAB")
  expect(hitNames(sortHits(hits, {}))).toBe("BCA")
})

test("filter radar menggabungkan rentang 30 menit dengan filter pool", () => {
  const filtered = (ranges: (typeof NO_FILTERS)["ranges"]) => hitNames(applyRadarFilters(hits, { ...NO_FILTERS, ranges }, capturedAt))
  expect(filtered({ pulseVolume: { min: "500", max: "" } })).toBe("BA")
  expect(filtered({ pulseVolume: { min: "500", max: "" }, pulseFee: { min: "2", max: "" } })).toBe("A")
  expect(filtered({ tvl: { min: "101", max: "" } })).toBe("")
  expect(hitNames(applyRadarFilters(hits, { ...NO_FILTERS, isBestPerToken: true }, capturedAt))).toBe("B")
})

test("hasil LP di radar bisa diurutkan dan difilter, dan pool tanpa estimasi tidak ikut lolos", () => {
  const withReturn = (name: string, netPct: number | null): RadarHit => {
    const source = hit(name, 1, 1)
    if (base.estimate === null) throw new Error("fixture tanpa estimasi")
    return { ...source, assessment: { ...source.assessment, estimate: netPct === null ? null : { ...base.estimate, netPct } } }
  }
  const returns = [withReturn("N", null), withReturn("L", -4), withReturn("H", 8), withReturn("Z", 0)]
  const filtered = (min: string, max: string) => hitNames(applyRadarFilters(returns, { ...NO_FILTERS, ranges: { lpReturn: { min, max } } }, capturedAt))
  expect(hitNames(sortHits(returns, { lpReturn: "desc" }))).toBe("HZLN")
  expect(hitNames(sortHits(returns, { lpReturn: "asc" }))).toBe("LZHN")
  expect(filtered("0", "")).toBe("HZ")
  expect(filtered("", "0")).toBe("LZ")
  expect(filtered("", "")).toBe("NLHZ")
})

test("beberapa kriteria digabung: yang bagus di semuanya mengalahkan yang hanya menang di satu", () => {
  const list = [hit("V", 1_000_000, 1), hit("F", 1, 90), hit("X", 5, 2), hit("B", 900, 80)]
  const order = (sorting: Sorting<"volume" | "fee">) => hitNames(sortHits(list, sorting))
  expect(order({ volume: "desc" })).toBe("VBXF")
  expect(order({ fee: "desc" })).toBe("FBXV")
  expect(order({ volume: "desc", fee: "desc" })).toBe("BVFX")
  expect(order({ fee: "desc", volume: "desc" })).toBe("BVFX")
  expect(order({ volume: "desc", fee: "asc" })).toBe("VXBF")
})

test("centang menambah dan melepas kriteria tanpa menyentuh yang lain, apa pun arahnya", () => {
  const both = toggleSort<SortKey>({ tvl: "desc" }, "volume", "desc")
  expect(both).toEqual({ tvl: "desc", volume: "desc" })
  expect(toggleSort<SortKey>(flipSort<SortKey>(both, "volume"), "volume", "desc")).toEqual({ tvl: "desc" })
})

test("judul kolom: tambah, balik arah, lalu lepas", () => {
  const added = cycleSort<SortKey>({ tvl: "desc" }, "volume", "desc")
  expect(added).toEqual({ tvl: "desc", volume: "desc" })
  const flipped = cycleSort<SortKey>(added, "volume", "desc")
  expect(flipped).toEqual({ tvl: "desc", volume: "asc" })
  expect(cycleSort<SortKey>(flipped, "volume", "desc")).toEqual({ tvl: "desc" })
})

test("urutan tersimpan yang rusak atau tidak dikenal diabaikan", () => {
  const keys = ["tvl", "volume"] as const
  expect(parseSorting('{"tvl":"asc","lama":"desc","volume":"naik"}', keys)).toEqual({ tvl: "asc" })
  for (const saved of [null, "null", "bukan json"]) expect(parseSorting(saved, keys)).toEqual({})
})
