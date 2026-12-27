export interface MovingBubble {
  readonly address: string
  readonly x: number
  readonly y: number
  readonly r: number
}

/** Dorong bubble yang bersentuhan sambil menjaga bubble yang ditarik di bawah pointer. */
export const separateBubbles = (bubbles: ReadonlyArray<MovingBubble>, active: string, x: number, y: number, width: number, height: number) => {
  const result = bubbles.map((bubble) => ({ ...bubble }))
  const clamp = (bubble: typeof result[number]) => {
    bubble.x = Math.max(bubble.r, Math.min(width - bubble.r, bubble.x))
    bubble.y = Math.max(bubble.r, Math.min(height - bubble.r, bubble.y))
  }
  const grabbed = result.find((bubble) => bubble.address === active)
  if (grabbed === undefined) return result
  grabbed.x = x
  grabbed.y = y
  clamp(grabbed)
  for (let step = 0; step < 10; step++) {
    let changed = false
    for (let i = 0; i < result.length; i++) {
      const a = result[i]!
      for (let j = i + 1; j < result.length; j++) {
        const b = result[j]!
        const dx = b.x - a.x
        const dy = b.y - a.y
        const distance = Math.hypot(dx, dy)
        const overlap = a.r + b.r + 3 - distance
        if (overlap <= .1 || (a === grabbed && b === grabbed)) continue
        const nx = distance < .001 ? Math.cos(j * 2.4) : dx / distance
        const ny = distance < .001 ? Math.sin(j * 2.4) : dy / distance
        const aShare = a === grabbed ? 0 : b === grabbed ? 1 : .5
        const bShare = 1 - aShare
        a.x -= nx * overlap * aShare
        a.y -= ny * overlap * aShare
        b.x += nx * overlap * bShare
        b.y += ny * overlap * bShare
        clamp(a)
        clamp(b)
        changed = true
      }
    }
    if (!changed) break
  }
  return result
}
