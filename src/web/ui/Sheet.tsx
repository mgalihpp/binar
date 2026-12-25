import { type PointerEvent, type ReactNode, type TouchEvent, useEffect, useRef } from "react"
import { Icon } from "./parts.tsx"
import { say } from "../../report/language.ts"
import { prefersReducedMotion } from "./motion.ts"

const DISMISS_PX = 110
const EXIT = { duration: 220, easing: "cubic-bezier(.4, 0, 1, 1)" } as const

/** Layar HP yang tersisa di atas keyboard selalu lebih pendek dari ini. */
const COMPACT_PX = 560

/** Sebagian browser menutupi halaman dengan keyboard, sebagian lagi mengecilkannya. Panel mengikuti bagian yang masih terlihat. */
const followKeyboard = (sheet: HTMLElement): (() => void) => {
  const viewport = window.visualViewport
  if (viewport === null) return () => {}
  const fit = () => {
    const isZoomed = viewport.scale > 1.01
    const covered = isZoomed ? 0 : Math.max(0, innerHeight - viewport.height - viewport.offsetTop)
    sheet.style.setProperty("--covered", `${covered}px`)
    sheet.style.setProperty("--visible", isZoomed ? "100dvh" : `${viewport.height}px`)
    const isCompact = !isZoomed && viewport.height < COMPACT_PX
    sheet.toggleAttribute("data-compact", isCompact)
    const focused = document.activeElement
    if (isCompact && focused !== null && sheet.contains(focused)) focused.scrollIntoView({ block: "nearest" })
  }
  fit()
  viewport.addEventListener("resize", fit)
  viewport.addEventListener("scroll", fit)
  return () => {
    viewport.removeEventListener("resize", fit)
    viewport.removeEventListener("scroll", fit)
  }
}

/** Menggeser isi panel menutup keyboard, seperti di aplikasi biasa. */
const dismissKeyboard = ({ target }: TouchEvent) => {
  const focused = document.activeElement
  if (focused instanceof HTMLInputElement && focused !== target) focused.blur()
}

interface SheetProps {
  readonly title: string
  readonly className?: string
  readonly onClose: () => void
  readonly children: (close: () => void) => ReactNode
}

/** Muncul dari bawah di layar kecil, di tengah pada layar lebar. Bisa ditarik turun untuk menutup. */
export const Sheet = ({ children, className = "", onClose, title }: SheetProps) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const dragStart = useRef<number | null>(null)
  useEffect(() => {
    dialog.current?.showModal()
    // showModal memfokuskan tombol pertama, padahal pencarian harus langsung bisa diketik.
    dialog.current?.querySelector<HTMLInputElement>("input[type=search]")?.focus()
    return dialog.current === null ? undefined : followKeyboard(dialog.current)
  }, [])

  const close = () => {
    const element = dialog.current
    if (element === null) return
    if (prefersReducedMotion()) return element.close()
    const isCentered = matchMedia("(min-width: 700px)").matches
    element.animate({ opacity: 0 }, { ...EXIT, fill: "forwards", pseudoElement: "::backdrop" })
    void element.animate(isCentered ? { opacity: 0, scale: 0.97 } : { translate: "0 100%" }, { ...EXIT, fill: "forwards" }).finished.then(() => element.close())
  }
  const move = (offset: number) => dialog.current?.style.setProperty("translate", `0 ${Math.max(0, offset)}px`)
  const endDrag = (event: PointerEvent) => {
    if (dragStart.current === null) return
    const offset = event.clientY - dragStart.current
    dragStart.current = null
    if (offset > DISMISS_PX) close()
    else {
      dialog.current?.animate({ translate: [`0 ${Math.max(0, offset)}px`, "0 0"] }, { duration: 250, easing: "cubic-bezier(.2, .8, .2, 1)" })
      dialog.current?.style.removeProperty("translate")
    }
  }

  return (
    <dialog
      ref={dialog}
      className={`sheet ${className}`}
      aria-label={title}
      onClose={onClose}
      onTouchMove={dismissKeyboard}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => event.target === event.currentTarget && close()}
    >
      <div className="sheet-frame">
        <header
          onPointerDown={(event) => {
            if ((event.target as Element).closest("button") !== null) return
            dragStart.current = event.clientY
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => dragStart.current !== null && move(event.clientY - dragStart.current)}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <i className="grabber" />
          <h2>{title}</h2>
          <button type="button" className="round" aria-label={say("Tutup", "Close")} onClick={close}><Icon name="close" /></button>
        </header>
        {children(close)}
      </div>
    </dialog>
  )
}
