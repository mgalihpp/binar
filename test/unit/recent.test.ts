import { expect, test } from "bun:test"
import { identifyRecent, parseRecent, recentAddress, withRecent } from "../../src/web/ui/recent.ts"
import type { PoolAssessment } from "../../src/domain/Assessment.ts"
import { pools } from "./fixtures.ts"

const entry = (address: string) => ({ address, symbol: address, icon: "", note: "" })

test("pencarian yang diulang pindah ke depan tanpa ganda", () => {
  expect(withRecent([entry("a"), entry("b")], entry("b")).map(({ address }) => address)).toEqual(["b", "a"])
})

test("riwayat dibatasi enam, yang terlama dibuang", () => {
  const full = ["a", "b", "c", "d", "e", "f"].map(entry)
  expect(withRecent(full, entry("g")).map(({ address }) => address)).toEqual(["g", "a", "b", "c", "d", "e"])
})

test("isi penyimpanan yang rusak diabaikan", () => {
  expect(parseRecent(null)).toEqual([])
  expect(parseRecent("{rusak")).toEqual([])
  expect(parseRecent("{}")).toEqual([])
  expect(parseRecent(JSON.stringify([null, { address: 1 }, entry("a")]))).toEqual([entry("a")])
})

test("alamat yang ditempel mendapat nama dan gambar dari laporannya", () => {
  const pool = pools.solUsdc
  const report = { focus: { pool } as PoolAssessment, token: { ...pool.base, icon: "https://x/base.png" } }
  const [asPool] = identifyRecent([recentAddress(pool.address)], pool.address, report)
  expect(asPool).toMatchObject({ symbol: pool.name, quote: { symbol: pool.quote.symbol } })
  const [asToken, other] = identifyRecent([recentAddress(pool.base.address), entry("b")], pool.base.address, report)
  expect(asToken).toEqual({ address: pool.base.address, symbol: pool.base.symbol, icon: "https://x/base.png", note: "" })
  expect(other).toEqual(entry("b"))
})

test("riwayat yang sudah bergambar tidak ditimpa", () => {
  const known = { ...entry(pools.solUsdc.address), icon: "https://x/a.png" }
  expect(identifyRecent([known], known.address, { focus: { pool: pools.solUsdc } as PoolAssessment, token: null })).toEqual([known])
})
