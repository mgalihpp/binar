import { expect, test } from "bun:test"
import { MAX_WATCHED, parseWatchlist, toggled } from "../../src/web/ui/watchlist.ts"

const entry = (address: string) => ({ address, symbol: address, icon: "", note: "" })

test("bintang menyimpan pool di depan, dan menghapusnya bila diketuk lagi", () => {
  const saved = toggled([entry("a")], entry("b"))
  expect(saved).toEqual([entry("b"), entry("a")])
  expect(toggled(saved, entry("a"))).toEqual([entry("b")])
})

test("watchlist yang penuh tidak membuang pool lama, tapi isinya tetap bisa dihapus", () => {
  const full = Array.from({ length: MAX_WATCHED }, (_, i) => entry(String(i)))
  expect(toggled(full, entry("baru"))).toEqual(full)
  expect(toggled(full, entry("0"))).toEqual(full.slice(1))
})

test("isi penyimpanan yang rusak diabaikan", () => {
  expect(parseWatchlist(null)).toEqual([])
  expect(parseWatchlist("{rusak")).toEqual([])
  expect(parseWatchlist(JSON.stringify([null, { address: 1 }, entry("a")]))).toEqual([entry("a")])
})
