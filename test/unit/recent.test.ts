import { expect, test } from "bun:test"
import { parseRecent, withRecent } from "../../src/web/ui/recent.ts"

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
