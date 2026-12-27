import { describe, expect, test } from "bun:test"
import { separateBubbles } from "../../src/web/ui/bubbleCollision.ts"

describe("bubble collision", () => {
  test("bubble yang disentuh terdorong dan bubble aktif tetap mengikuti pointer", () => {
    const result = separateBubbles([
      { address: "a", x: 40, y: 50, r: 15 },
      { address: "b", x: 75, y: 50, r: 15 }
    ], "a", 60, 50, 150, 100)
    expect(result[0]).toMatchObject({ x: 60, y: 50 })
    expect(result[1]!.x).toBeGreaterThan(75)
    expect(result[1]!.x - result[0]!.x).toBeCloseTo(33)
  })

  test("bubble tetap berada dalam area", () => {
    const result = separateBubbles([{ address: "a", x: 30, y: 30, r: 10 }], "a", -20, 200, 100, 100)
    expect(result[0]).toMatchObject({ x: 10, y: 90 })
  })
})
