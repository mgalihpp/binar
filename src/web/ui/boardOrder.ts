import { type PointerEvent as ReactPointerEvent, type RefObject, useEffect, useRef, useState } from "react"
import { TOKEN_GROUPS, type TokenGroup } from "../../domain/Radar.ts"

const STORAGE_KEY = "tideonix.radarOrder"
/** Jarak dari tepi papan yang membuat papan ikut bergulir selama kolom digeser. */
const EDGE_PX = 56
const SCROLL_PX = 12

type Order = ReadonlyArray<TokenGroup>

/** Grup yang tidak dikenal dibuang, dan grup yang belum tersimpan ditaruh di belakang. */
export const parseOrder = (saved: string | null): Order => {
  const known = [...new Set((saved ?? "").split(","))].flatMap((name) => TOKEN_GROUPS.find((group) => group === name) ?? [])
  return [...known, ...TOKEN_GROUPS.filter((group) => !known.includes(group))]
}

export const moveTo = (order: Order, group: TokenGroup, index: number): Order => {
  const rest = order.filter((other) => other !== group)
  return [...rest.slice(0, index), group, ...rest.slice(index)]
}

interface Drag {
  readonly group: TokenGroup
  readonly from: number
  readonly to: number
  readonly offset: number
  /** Jarak antara tepi kiri dua kolom yang bersebelahan. */
  readonly step: number
}

/**
 * Selama digeser, kolom hanya dipindah lewat `transform`. Urutan elemennya baru berubah
 * saat dilepas, karena memindahkan elemen membuat guliran di dalam kolom kembali ke atas.
 */
export const useBoardOrder = (board: RefObject<HTMLElement | null>) => {
  const [order, setOrder] = useState<Order>(() => parseOrder(localStorage.getItem(STORAGE_KEY)))
  const [drag, setDrag] = useState<Drag | null>(null)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const save = (next: Order) => {
    setOrder(next)
    localStorage.setItem(STORAGE_KEY, next.join())
  }

  const start = (group: TokenGroup, event: ReactPointerEvent<HTMLElement>) => {
    const root = board.current
    const isGrip = event.target instanceof Element && event.target.closest(".grip") !== null
    // Dengan jari, hanya pegangannya yang menggeser. Sisa judul tetap untuk menggulir papan.
    if (root === null || stop.current !== null || event.button !== 0 || !(isGrip || event.pointerType === "mouse")) return
    const [first, second] = root.children
    if (!(first instanceof HTMLElement && second instanceof HTMLElement)) return
    event.preventDefault()

    const step = second.offsetLeft - first.offsetLeft
    const from = order.indexOf(group)
    const { pointerId, clientX: startX } = event
    const startScroll = root.scrollLeft
    let x = startX
    let last: Drag = { group, from, to: from, offset: 0, step }

    const place = () => {
      const moved = x - startX + root.scrollLeft - startScroll
      const offset = Math.max(-from * step, Math.min((order.length - 1 - from) * step, moved))
      last = { ...last, offset, to: from + Math.round(offset / step) }
      setDrag(last)
    }
    let frame = requestAnimationFrame(function follow() {
      const { left, right } = root.getBoundingClientRect()
      const direction = x > right - EDGE_PX ? 1 : x < left + EDGE_PX ? -1 : 0
      const before = root.scrollLeft
      if (direction !== 0 && Math.abs(x - startX) > EDGE_PX / 4) root.scrollLeft += direction * SCROLL_PX
      if (root.scrollLeft !== before) place()
      frame = requestAnimationFrame(follow)
    })

    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return
      x = move.clientX
      place()
    }
    const finish = (isKept: boolean) => {
      stop.current?.()
      setDrag(null)
      if (isKept && last.to !== from) save(moveTo(order, group, last.to))
    }
    const onUp = (up: PointerEvent) => { if (up.pointerId === pointerId) finish(true) }
    const onCancel = (cancel: PointerEvent) => { if (cancel.pointerId === pointerId) finish(false) }
    const onKey = (key: KeyboardEvent) => { if (key.key === "Escape") finish(false) }
    addEventListener("pointermove", onMove)
    addEventListener("pointerup", onUp)
    addEventListener("pointercancel", onCancel)
    addEventListener("keydown", onKey)
    stop.current = () => {
      cancelAnimationFrame(frame)
      removeEventListener("pointermove", onMove)
      removeEventListener("pointerup", onUp)
      removeEventListener("pointercancel", onCancel)
      removeEventListener("keydown", onKey)
      stop.current = null
    }
    setDrag(last)
  }

  /** Untuk keyboard. */
  const nudge = (group: TokenGroup, by: -1 | 1) => {
    const to = order.indexOf(group) + by
    if (to >= 0 && to < order.length) save(moveTo(order, group, to))
  }

  const shiftOf = (group: TokenGroup): string | undefined => {
    if (drag === null) return undefined
    if (group === drag.group) return `translateX(${drag.offset}px)`
    const index = order.indexOf(group)
    const shift = index > drag.from && index <= drag.to ? -drag.step : index < drag.from && index >= drag.to ? drag.step : 0
    return `translateX(${shift}px)`
  }

  return { order, dragged: drag?.group ?? null, start, nudge, shiftOf }
}
