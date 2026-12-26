import { expect, test } from "bun:test"
import { moveTo, parseOrder } from "../../src/web/ui/boardOrder.ts"

test("urutan papan radar yang tersimpan dipulihkan, grup asing dibuang, grup baru ikut di belakang", () => {
  expect(parseOrder(null)).toEqual(["new", "meme", "other", "major", "stock"])
  expect(parseOrder("stock,hapus,stock,meme")).toEqual(["stock", "meme", "new", "other", "major"])
})

test("kolom pindah ke posisi tujuannya ke kiri maupun ke kanan", () => {
  const order = parseOrder(null)
  expect(moveTo(order, "new", 2)).toEqual(["meme", "other", "new", "major", "stock"])
  expect(moveTo(order, "stock", 0)).toEqual(["stock", "new", "meme", "other", "major"])
})
