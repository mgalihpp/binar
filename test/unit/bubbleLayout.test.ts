import { expect, test } from "bun:test"
import { computeBubbleLayout } from "../../src/web/ui/bubbleLayout.ts"

test("bubble tetap di dalam area dan tidak saling menutupi", () => {
  const width = 540
  const { circles, height } = computeBubbleLayout({ weights: Array.from({ length: 40 }, (_, i) => 1 - i / 39), width })
  expect(circles).toHaveLength(40)
  for (const [i, a] of circles.entries()) {
    expect(a.x - a.r).toBeGreaterThanOrEqual(-.01)
    expect(a.x + a.r).toBeLessThanOrEqual(width + .01)
    expect(a.y - a.r).toBeGreaterThanOrEqual(0)
    expect(a.y + a.r).toBeLessThanOrEqual(height)
    for (const b of circles.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r)
  }
  expect(circles[0]!.r).toBeGreaterThan(circles[1]!.r)
  expect(Math.min(...circles.map(({ r }) => r))).toBeGreaterThanOrEqual(48)
})

test("bobot sama menghasilkan ukuran sama dan radar tetap muat", () => {
  const { circles, height } = computeBubbleLayout({ weights: [.5, .5, .3, .1, 1], width: 340, maxHeight: 260 })
  expect(height).toBeLessThanOrEqual(260)
  expect(circles.find(({ index }) => index === 0)?.r).toBe(circles.find(({ index }) => index === 1)?.r)
})
