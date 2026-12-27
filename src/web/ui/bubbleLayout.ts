export interface BubbleLayoutInput {
  readonly weights: ReadonlyArray<number>
  readonly width: number
  readonly maxHeight?: number
  readonly compact?: boolean
}

export interface BubbleLayout {
  readonly circles: ReadonlyArray<{ readonly index: number; readonly x: number; readonly y: number; readonly r: number }>
  readonly height: number
}

/** Fungsi mandiri ini juga dijalankan di worker. Urutan kandidat mengikuti susunan bubble semula. */
export function computeBubbleLayout({ weights, width, maxHeight, compact = false }: BubbleLayoutInput): BubbleLayout {
  const ranks = new Map([...new Set(weights)].toSorted((a, b) => b - a).map((weight, index) => [weight, index]))
  const directions = Array.from({ length: 48 }, (_, step) => {
    const angle = step * Math.PI / 24
    return { x: Math.cos(angle), y: Math.sin(angle) }
  })
  const pack = (heightLimit: number, scale = 1, minScale = 1): BubbleLayout => {
    const fitted = Number.isFinite(heightLimit)
    const radiusLimit = Math.min(fitted ? 112 : 110, width * (fitted ? .29 : .24), Math.max(20, (heightLimit - 12) / 2))
    const minRadius = Math.min(fitted ? 36 : 16, radiusLimit * .8) * minScale
    const maxRadius = minRadius + (radiusLimit - minRadius) * scale
    const ranked = weights.map((weight, index) => ({
      index, r: minRadius + (maxRadius - minRadius) * Math.pow(weight, 1.3) / (compact ? 1 + (ranks.get(weight) ?? 0) * .7 : 1)
    })).toSorted((a, b) => b.r - a.r)
    const circles: Array<{ index: number; x: number; y: number; r: number }> = []
    const gap = Math.max(2, 3 * scale)
    for (const { index, r } of ranked) {
      let x = 0
      let y = 0
      if (circles.length > 0) {
        let best = Infinity
        for (const neighbor of circles) {
          const distance = neighbor.r + r + gap
          for (const direction of directions) {
            const cx = neighbor.x + direction.x * distance
            const cy = neighbor.y + direction.y * distance
            if (Math.abs(cx) + r > width / 2) continue
            const cost = cx * cx + cy * cy
            if (cost >= best) continue
            if (circles.some((c) => (c.x - cx) ** 2 + (c.y - cy) ** 2 < (c.r + r + gap - .01) ** 2)) continue
            best = cost
            x = cx
            y = cy
          }
        }
        if (!Number.isFinite(best)) {
          x = 0
          y = Math.max(...circles.map((c) => c.y + c.r)) + r + gap
        }
      }
      circles.push({ index, x, y, r })
    }
    const top = Math.min(0, ...circles.map((c) => c.y - c.r))
    const bottom = Math.max(0, ...circles.map((c) => c.y + c.r))
    return { circles: circles.map((c) => ({ ...c, x: c.x + width / 2, y: c.y - top + 6 })), height: bottom - top + 12 }
  }
  let result = pack(maxHeight ?? Infinity)
  if (maxHeight === undefined || result.height <= maxHeight) return result
  let low = .1
  let high = 1
  for (let step = 0; step < 8; step++) {
    const scale = (low + high) / 2
    const candidate = pack(maxHeight, scale)
    if (candidate.height <= maxHeight) {
      result = candidate
      low = scale
    } else high = scale
  }
  if (result.height <= maxHeight) return result
  result = pack(maxHeight, .01, .1)
  low = .1
  high = 1
  for (let step = 0; step < 8; step++) {
    const size = (low + high) / 2
    const candidate = pack(maxHeight, .01, size)
    if (candidate.height <= maxHeight) {
      result = candidate
      low = size
    } else high = size
  }
  return result
}
