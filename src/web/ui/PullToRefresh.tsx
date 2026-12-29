import { useEffect, useRef, useState } from "react"
import { Icon } from "./parts.tsx"
import { say } from "../../report/language.ts"

const THRESHOLD_PX = 64
const MAX_PULL_PX = 110
/** Data dari cache kembali seketika; tanpa jeda ini gesturnya terasa tidak merespons. */
const MIN_SPIN_MS = 600

interface PullToRefreshProps {
  readonly isLoading: boolean
  readonly onRefresh: () => void
}

/** Ditaruh sebagai anak pertama halaman; halaman itulah yang ikut turun saat ditarik. */
export const PullToRefresh = ({ isLoading, onRefresh }: PullToRefreshProps) => {
  const indicator = useRef<HTMLDivElement>(null)
  const refresh = useRef(onRefresh)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const isRefreshing = startedAt !== null

  useEffect(() => {
    refresh.current = onRefresh
  }, [onRefresh])

  useEffect(() => {
    const page = indicator.current?.parentElement
    if (!page || isRefreshing) return
    let start: { readonly x: number; readonly y: number } | null = null
    let pull = 0

    const show = (offset: number) => {
      pull = offset
      page.style.setProperty("--pull", `${offset}px`)
      page.style.setProperty("--pull-progress", String(Math.min(1, offset / THRESHOLD_PX)))
      page.toggleAttribute("data-pulling", offset > 0)
    }
    const begin = (event: TouchEvent) => {
      const touch = event.touches[0]
      const isVisible = page.getClientRects().length > 0
      // Kolom radar punya gulirannya sendiri; menarik ke bawah di sana berarti kembali ke atas kolom dulu.
      const isInScrolledColumn = event.target instanceof Element && (event.target.closest(".column > ul")?.scrollTop ?? 0) > 0
      // Di desktop drawer laporan tetap terbuka di samping daftar; tarikan di daftar jangan ikut menyegarkan.
      const drawerLocksList = matchMedia("(min-width: 1100px)").matches && document.querySelector(".detail-dialog[open]") !== null
      const canPull = event.touches.length === 1 && isVisible && scrollY <= 0 && !isInScrolledColumn && document.querySelector("dialog:modal") === null && !drawerLocksList
      start = canPull && touch !== undefined ? { x: touch.clientX, y: touch.clientY } : null
    }
    const move = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (start === null || touch === undefined) return
      const down = touch.clientY - start.y
      // Geser ke samping milik deretan chip, geser ke atas milik scroll biasa.
      if (pull === 0 && (down <= 0 || Math.abs(touch.clientX - start.x) > down)) {
        start = null
        return
      }
      event.preventDefault()
      show(Math.min(MAX_PULL_PX, Math.max(0, down) * 0.5))
    }
    const end = () => {
      if (start !== null && pull >= THRESHOLD_PX) {
        setStartedAt(Date.now())
        refresh.current()
      }
      start = null
      show(0)
    }

    page.addEventListener("touchstart", begin, { passive: true })
    page.addEventListener("touchmove", move, { passive: false })
    page.addEventListener("touchend", end)
    page.addEventListener("touchcancel", end)
    return () => {
      page.removeEventListener("touchstart", begin)
      page.removeEventListener("touchmove", move)
      page.removeEventListener("touchend", end)
      page.removeEventListener("touchcancel", end)
    }
  }, [isRefreshing])

  useEffect(() => {
    if (startedAt === null || isLoading) return
    const timer = setTimeout(() => setStartedAt(null), Math.max(0, startedAt + MIN_SPIN_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [isLoading, startedAt])

  return (
    <div ref={indicator} className={`pull${isRefreshing ? " refreshing" : ""}`} role="status">
      <Icon name="refresh" />
      {isRefreshing ? <span className="visually-hidden">{say("Memperbarui data", "Refreshing data")}</span> : null}
    </div>
  )
}
