import { type RefObject, useEffect } from "react"
import { prefersReducedMotion } from "./motion.ts"

/** Putaran roda dengan jeda di bawah ini dianggap satu gerakan. */
const GESTURE_GAP_MS = 200
const LINE_PX = 32
/** Trackpad mengirim langkah kecil yang sudah halus; roda mouse melompat jauh, jadi perlu dianimasikan. */
const WHEEL_STEP_PX = 50

const isInsideVerticalScroller = (target: EventTarget | null, board: HTMLElement): boolean => {
  for (let node = target instanceof Element ? target : null; node !== null && node !== board && node !== document.body; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) return true
  }
  return false
}

/** Roda mouse di mana pun di halaman menggeser papan ke samping, kecuali di atas kolom yang masih bisa digulir naik-turun. */
export const useSidewaysWheel = (ref: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    let lastAt = -Infinity
    let isSideways = false
    let goal = 0

    const onWheel = (event: WheelEvent) => {
      const board = ref.current
      if (board === null || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      const end = board.scrollWidth - board.clientWidth
      if (end <= 0 || document.querySelector("dialog:modal") !== null) return

      // Arah dikunci per gerakan, supaya kolom panjang yang lewat di bawah kursor tidak merebut gulirannya.
      if (event.timeStamp - lastAt > GESTURE_GAP_MS) {
        isSideways = !isInsideVerticalScroller(event.target, board)
        goal = board.scrollLeft
      }
      lastAt = event.timeStamp
      if (!isSideways) return

      event.preventDefault()
      const delta = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * LINE_PX : event.deltaY
      goal = Math.max(0, Math.min(end, goal + delta))
      board.scrollTo({ left: goal, behavior: Math.abs(delta) >= WHEEL_STEP_PX && !prefersReducedMotion() ? "smooth" : "instant" })
    }

    document.addEventListener("wheel", onWheel, { passive: false })
    return () => document.removeEventListener("wheel", onWheel)
  }, [ref])
}
