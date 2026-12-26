import { type PointerEvent, type ReactNode, type TouchEvent, useEffect, useRef } from "react"
import { Icon } from "./parts.tsx"
import { say } from "../../report/language.ts"
import { dismiss, present } from "./motion.ts"

/** Mulai lebar ini panel tampil di tengah dan yang bergulir adalah layarnya. Sama dengan batas di styles.css. */
const isCentered = (): boolean => matchMedia("(min-width: 700px)").matches

const DISMISS_PX = 110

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
  /** Tombol kembali di kiri judul, untuk panel yang punya halaman dalam. */
  readonly onBack?: () => void
  readonly children: (close: () => void) => ReactNode
}

/** Muncul dari bawah di layar kecil, di tengah pada layar lebar. Bisa ditarik turun untuk menutup. */
export const Sheet = ({ children, className = "", onBack, onClose, title }: SheetProps) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const dragStart = useRef<number | null>(null)
  const isBackdropPressed = useRef(false)
  useEffect(() => {
    if (dialog.current !== null) present(dialog.current)
    // showModal memfokuskan tombol pertama, padahal pencarian harus langsung bisa diketik.
    dialog.current?.querySelector<HTMLInputElement>("input[type=search]")?.focus()
    return dialog.current === null ? undefined : followKeyboard(dialog.current)
  }, [])

  const close = () => {
    const element = dialog.current
    if (element === null) return
    dismiss(element, isCentered() ? { opacity: 0 } : { translate: "0 100%" })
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
      // Menyeleksi teks sampai keluar panel juga berakhir sebagai klik di latar, jadi awal tekanannya ikut diperiksa.
      onPointerDown={({ currentTarget, target }) => { isBackdropPressed.current = target === currentTarget }}
      onClick={({ currentTarget, target }) => isBackdropPressed.current && target === currentTarget && close()}
    >
      <div className="sheet-frame">
        <header
          onPointerDown={(event) => {
            if (isCentered() || (event.target as Element).closest("button") !== null) return
            dragStart.current = event.clientY
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => dragStart.current !== null && move(event.clientY - dragStart.current)}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <i className="grabber" />
          {onBack === undefined ? null : <button type="button" className="round" aria-label={say("Kembali", "Back")} onClick={onBack}><Icon name="back" /></button>}
          <h2>{title}</h2>
          <button type="button" className="round" aria-label={say("Tutup", "Close")} onClick={close}><Icon name="close" /></button>
        </header>
        {children(close)}
      </div>
    </dialog>
  )
}
