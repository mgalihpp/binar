import { type ReactNode, useLayoutEffect, useRef } from "react"
import type { Hold } from "./data.ts"
import { dismiss, WIDE } from "./motion.ts"

interface DetailDialogProps {
  readonly label: string
  readonly hold: Hold
  readonly onClose: () => void
  readonly children: (close: () => void) => ReactNode
}

/** Dialog di atas daftar pada layar lebar, halaman biasa di layar sempit. Isinya tidak dimuat ulang saat lebar layar berubah. */
export const DetailDialog = ({ children, hold, label, onClose }: DetailDialogProps) => {
  const dialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const element = dialog.current
    if (element === null) return
    const wide = matchMedia(WIDE)
    const present = () => {
      if (element.open) element.close()
      if (!wide.matches) {
        element.open = true
        return
      }
      const page = document.documentElement
      page.style.setProperty("--scrollbar", `${innerWidth - page.clientWidth}px`)
      element.showModal()
    }
    present()
    wide.addEventListener("change", present)
    return () => wide.removeEventListener("change", present)
  }, [])

  const close = () => {
    const element = dialog.current
    if (element?.matches(":modal")) dismiss(element, { opacity: 0 })
    else onClose()
  }

  return (
    <dialog
      ref={dialog}
      className="detail-dialog"
      aria-label={label}
      // Event close datang belakangan; bila dialog sudah dibuka lagi dalam mode lain, laporannya tidak ditutup.
      onClose={() => dialog.current?.open || onClose()}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      // Bukan onClick: menyeleksi teks sampai keluar dialog juga berakhir sebagai klik di latar.
      // Scrollbar juga milik dialog, jadi menariknya tidak boleh menutup.
      onPointerDown={({ clientX, currentTarget, target }) => target === currentTarget && clientX < currentTarget.clientWidth && close()}
    >
      <div className="detail-pane" {...hold.handlers}>{children(close)}</div>
    </dialog>
  )
}
