import { useLayoutEffect, useRef } from "react"

const GLIDE = { duration: 380, easing: "cubic-bezier(.2, .8, .2, 1)" } as const

const EXIT = { duration: 220, easing: "cubic-bezier(.4, 0, 1, 1)", fill: "forwards" } as const

/** Mulai lebar ini laporan tampil sebagai drawer di kanan daftar. Sama dengan batas di styles.css. */
export const WIDE = "(min-width: 1100px)"

export const prefersReducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches

/** Membuka dialog modal. Lebar scrollbar halaman dicatat supaya halaman di belakangnya tidak bergeser saat scrollbar itu hilang. */
export const present = (dialog: HTMLDialogElement): void => {
  const page = document.documentElement
  // Dialog lain yang masih menutup sudah menyembunyikan scrollbar, jadi ukurannya tidak bisa dibaca lagi.
  if (document.querySelector("dialog:modal") === null) page.style.setProperty("--scrollbar", `${innerWidth - page.clientWidth}px`)
  dialog.showModal()
}

/** Menutup dialog setelah gerakan keluarnya selesai. */
export const dismiss = (dialog: HTMLDialogElement, exit: PropertyIndexedKeyframes): void => {
  if (prefersReducedMotion()) return dialog.close()
  dialog.animate({ opacity: 0 }, { ...EXIT, pseudoElement: "::backdrop" })
  void dialog.animate(exit, EXIT).finished.then(() => dialog.close())
}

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
