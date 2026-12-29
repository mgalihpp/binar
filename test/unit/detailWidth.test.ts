import { expect, test } from "bun:test"
import { clampDetailWidth, DETAIL_WIDTH, maxDetailWidth } from "../../src/web/ui/detailWidth.ts"

test("lebar drawer laporan dijepit antara minimum dan sisa daftar", () => {
  expect(clampDetailWidth(200, 1440)).toBe(DETAIL_WIDTH.min)
  expect(clampDetailWidth(640.4, 1440)).toBe(640)
  expect(clampDetailWidth(2000, 1440)).toBe(1440 - DETAIL_WIDTH.list)
  expect(maxDetailWidth(500)).toBe(DETAIL_WIDTH.min)
  expect(clampDetailWidth(640, 500)).toBe(DETAIL_WIDTH.min)
})
