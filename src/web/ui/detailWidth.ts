/** Lebar drawer laporan di desktop. Daftar di kiri tetap punya ruang minimum. */
export const DETAIL_WIDTH = { min: 400, fallback: 640, list: 280 } as const

const KEY = "tideonix.detailWidth"

export const maxDetailWidth = (viewport: number): number =>
  Math.max(DETAIL_WIDTH.min, viewport - DETAIL_WIDTH.list)

export const clampDetailWidth = (width: number, viewport: number): number =>
  Math.min(maxDetailWidth(viewport), Math.max(DETAIL_WIDTH.min, Math.round(width)))

export const readDetailWidth = (): number => {
  const saved = Number(localStorage.getItem(KEY))
  return Number.isFinite(saved) && saved > 0 ? saved : DETAIL_WIDTH.fallback
}

export const saveDetailWidth = (width: number): void => {
  localStorage.setItem(KEY, String(Math.round(width)))
}
