import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { say } from "../../report/language.ts"
import type { Hold } from "./data.ts"
import { clampDetailWidth, DETAIL_WIDTH, maxDetailWidth, readDetailWidth, saveDetailWidth } from "./detailWidth.ts"
import { prefersReducedMotion, WIDE } from "./motion.ts"

interface DetailDialogProps {
  readonly label: string
  readonly hold: Hold
  readonly onClose: () => void
  readonly children: (close: () => void) => ReactNode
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
      // Bukan modal: daftar di belakang tetap di tempatnya dan tetap bisa diklik.
      if (wide.matches) element.show()
      else element.open = true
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
