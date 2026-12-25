import { useLayoutEffect, useRef } from "react"

const GLIDE = { duration: 380, easing: "cubic-bezier(.2, .8, .2, 1)" } as const

export const prefersReducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * Baris meluncur dari peringkat lamanya ke peringkat baru. Yang bergerak hanya gambarnya:
 * posisi di tata letak sudah final sejak awal, jadi tidak ada layout shift.
 */
export const useGlide = (order: ReadonlyArray<string>) => {
  const list = useRef<HTMLUListElement>(null)
  const previous = useRef(order)
  const signature = order.join()

  useLayoutEffect(() => {
    const ranks = new Map(previous.current.map((id, rank) => [id, rank]))
    previous.current = order
    if (list.current === null || ranks.size === 0 || prefersReducedMotion()) return
    const onScreen = [...list.current.children]
      .map((row, rank) => ({ row, rank, box: row.getBoundingClientRect() }))
      .filter(({ box }) => box.bottom > 0 && box.top < innerHeight)
    for (const { box, rank, row } of onScreen) {
      const from = ranks.get(order[rank] ?? "")
      if (from === rank) continue
      const offset = from === undefined ? 0 : Math.max(-innerHeight, Math.min(innerHeight, (from - rank) * box.height))
      row.animate([{ translate: `0 ${offset}px`, opacity: from === undefined ? 0 : 0.4 }, { translate: "0 0", opacity: 1 }], GLIDE)
    }
  }, [signature])

  return list
}
