import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { say } from "../../report/language.ts"
import type { Hold } from "./data.ts"
import { clampDetailWidth, DETAIL_WIDTH, maxDetailWidth, readDetailWidth, saveDetailWidth } from "./detailWidth.ts"
import { prefersReducedMotion, WIDE } from "./motion.ts"

/** Baris, ubin, bubble, dan kartu yang membuka laporan token atau pool. */
const POOL_PICK = "button.pool-row, button.heatmap-tile, button.pool-bubble, button.hit, .missing button.result"
/** Geseran di atas ini dianggap gulir, bukan ketukan untuk menutup drawer. */
const CLOSE_SLOP_PX = 8

interface DetailDialogProps {
  readonly label: string
  readonly hold: Hold
  readonly onClose: () => void
  readonly children: (close: () => void) => ReactNode
}

/**
 * Drawer terbuka: gulir daftar pindah ke panelnya, lalu dikembalikan saat laporan ditutup.
 * Kalau halaman tetap bergulir, scrollbar-nya menempel di tepi drawer dan roda di situ menggulir daftar.
 */
export const useDrawerListScroll = (open: boolean): void => {
  const listY = useRef(0)
  // Posisi daftar dicatat selagi halaman masih bergulir. Saat drawer terbuka, overflow halaman dimatikan dan scrollY jatuh ke 0.
  useEffect(() => {
    if (open) return
    const save = () => {
      // Mengunci gulir halaman menjatuhkan scrollY ke 0; posisi daftar yang tersimpan jangan ikut tertimpa.
      if (getComputedStyle(document.documentElement).overflowY === "hidden") return
      listY.current = scrollY
    }
    save()
    addEventListener("scroll", save, { passive: true })
    return () => removeEventListener("scroll", save)
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    const pane = document.querySelector<HTMLElement>(".list-pane")
    if (pane === null) return
    const wide = matchMedia(WIDE)
    let handed = false
    const take = () => {
      if (!wide.matches || handed) return
      const y = listY.current
      pane.scrollTop = y
      listY.current = pane.scrollTop || y
      // Panel baru bisa digulir setelah drawer terbuka; kalau belum, posisi daftar jangan dibuang.
      if (y > 0 && pane.scrollTop === 0) requestAnimationFrame(() => { pane.scrollTop = y })
      scrollTo(0, 0)
      handed = true
    }
    const give = () => {
      if (!handed) return
      handed = false
      scrollTo(0, listY.current)
    }
    // Dialog tertutup lebih dulu, panel daftar berhenti bisa digulir, dan scrollTop-nya jatuh ke 0.
    const remember = () => {
      if (pane.scrollHeight > pane.clientHeight + 1) listY.current = pane.scrollTop
    }
    take()
    pane.addEventListener("scroll", remember, { passive: true })
    const onWide = () => {
      if (wide.matches) take()
      else give()
    }
    wide.addEventListener("change", onWide)
    return () => {
      pane.removeEventListener("scroll", remember)
      wide.removeEventListener("change", onWide)
      give()
    }
  }, [open])
}

/** Halaman biasa di layar sempit, drawer kanan yang bisa diubah lebarnya di layar lebar. Isinya tidak dimuat ulang saat lebar layar berubah. */
export const DetailDialog = ({ children, hold, label, onClose }: DetailDialogProps) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const widthRef = useRef(readDetailWidth())
  const [viewport, setViewport] = useState(() => innerWidth)
  const [width, setWidth] = useState(() => clampDetailWidth(widthRef.current, innerWidth))
  const shown = clampDetailWidth(width, viewport)

  useLayoutEffect(() => {
    const element = dialog.current
    if (element === null) return
    const wide = matchMedia(WIDE)
    const show = () => {
      if (element.open) element.close()
      // Bukan modal: daftar di belakang tetap di tempatnya, bisa digulir, dan baris pool tetap bisa diklik.
      if (wide.matches) {
        const page = document.documentElement
        // Diukur sebelum scrollbar halaman hilang, supaya daftar tidak melebar saat drawer terbuka.
        page.style.setProperty("--scrollbar", `${innerWidth - page.clientWidth}px`)
        element.show()
      } else element.open = true
    }
    show()
    wide.addEventListener("change", show)
    return () => wide.removeEventListener("change", show)
  }, [])

  useEffect(() => {
    const fit = () => {
      setViewport(innerWidth)
      setWidth(clampDetailWidth(widthRef.current, innerWidth))
    }
    addEventListener("resize", fit)
    return () => removeEventListener("resize", fit)
  }, [])

  const close = useCallback(() => {
    const element = dialog.current
    if (element !== null && matchMedia(WIDE).matches && element.open) {
      if (prefersReducedMotion()) element.close()
      else void element.animate({ translate: "100% 0" }, { duration: 220, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" }).finished.then(() => element.close())
      return
    }
    onClose()
  }, [onClose])

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      // Sheet modal di atas drawer yang menutup lebih dulu.
      if (event.key !== "Escape" || !matchMedia(WIDE).matches || document.querySelector("dialog:modal") !== null || document.querySelector(":popover-open") !== null) return
      event.preventDefault()
      close()
    }
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [close])

  useEffect(() => {
    const origin = { x: 0, y: 0 }
    const onPointerDown = (event: globalThis.PointerEvent) => {
      origin.x = event.clientX
      origin.y = event.clientY
    }
    const onClick = (event: MouseEvent) => {
      const element = dialog.current
      if (element === null || !element.open || !matchMedia(WIDE).matches) return
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > CLOSE_SLOP_PX) return
      // composedPath tetap memuat asal klik setelah React melepas tombolnya, misalnya pilihan pool yang menutup menunya.
      const inside = event.composedPath().some((node) => node === element || (node instanceof Element && (node.matches("dialog:modal, [popover]") || node.closest(POOL_PICK) !== null)))
      if (inside) return
      close()
    }
    addEventListener("pointerdown", onPointerDown)
    addEventListener("click", onClick)
    return () => {
      removeEventListener("pointerdown", onPointerDown)
      removeEventListener("click", onClick)
    }
  }, [close])

  const commit = (next: number) => {
    const clamped = clampDetailWidth(next, innerWidth)
    widthRef.current = clamped
    setWidth(clamped)
    saveDetailWidth(clamped)
  }

  const resizeBy = (delta: number) => commit(shown + delta)

  const onResizeKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowLeft" ? 24 : event.key === "ArrowRight" ? -24 : 0
    if (step === 0 && event.key !== "Home" && event.key !== "End") return
    event.preventDefault()
    if (event.key === "Home") commit(DETAIL_WIDTH.min)
    else if (event.key === "End") commit(maxDetailWidth(innerWidth))
    else resizeBy(step)
  }

  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    document.body.classList.add("is-resizing-detail")
    const origin = { x: event.clientX, width: shown }
    const move = (next: globalThis.PointerEvent) => {
      const value = clampDetailWidth(origin.width + (origin.x - next.clientX), innerWidth)
      widthRef.current = value
      setWidth(value)
    }
    const stop = () => {
      handle.removeEventListener("pointermove", move)
      handle.removeEventListener("pointerup", stop)
      handle.removeEventListener("pointercancel", stop)
      document.body.classList.remove("is-resizing-detail")
      saveDetailWidth(widthRef.current)
    }
    handle.addEventListener("pointermove", move)
    handle.addEventListener("pointerup", stop)
    handle.addEventListener("pointercancel", stop)
  }

  return (
    <dialog
      ref={dialog}
      className="detail-dialog"
      aria-label={label}
      style={{ "--detail-width": `${shown}px` } as CSSProperties}
      // Event close datang belakangan; bila dialog sudah dibuka lagi dalam mode lain, laporannya tidak ditutup.
      onClose={() => dialog.current?.open || onClose()}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <div
        className="detail-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label={say("Ubah lebar laporan", "Resize report")}
        aria-valuemin={400}
        aria-valuemax={maxDetailWidth(viewport)}
        aria-valuenow={shown}
        tabIndex={0}
        onKeyDown={onResizeKey}
        onPointerDown={startResize}
      />
      <div className="detail-pane" {...hold.handlers}>{children(close)}</div>
    </dialog>
  )
}
