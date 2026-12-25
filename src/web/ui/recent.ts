const STORAGE_KEY = "binar.recent"
const MAX_RECENT = 6

/** Hasil pencarian yang pernah dibuka. Labelnya ikut disimpan karena poolnya bisa sudah keluar dari daftar screening. */
export interface RecentSearch {
  readonly address: string
  readonly symbol: string
  readonly icon: string
  /** Pembeda untuk pool dengan nama yang sama. Kosong kalau tidak perlu. */
  readonly note: string
}

const isRecent = (value: unknown): value is RecentSearch =>
  typeof value === "object" && value !== null &&
  (["address", "symbol", "icon", "note"] as const).every((key) => typeof (value as Record<string, unknown>)[key] === "string")

export const parseRecent = (json: string | null): ReadonlyArray<RecentSearch> => {
  try {
    const stored: unknown = JSON.parse(json ?? "[]")
    return Array.isArray(stored) ? stored.filter(isRecent).slice(0, MAX_RECENT) : []
  } catch {
    return []
  }
}

/** Yang terbaru di depan, tanpa alamat ganda. */
export const withRecent = (recent: ReadonlyArray<RecentSearch>, entry: RecentSearch): ReadonlyArray<RecentSearch> =>
  [entry, ...recent.filter(({ address }) => address !== entry.address)].slice(0, MAX_RECENT)

export const loadRecent = (): ReadonlyArray<RecentSearch> => parseRecent(localStorage.getItem(STORAGE_KEY))
export const saveRecent = (entry: RecentSearch): void => localStorage.setItem(STORAGE_KEY, JSON.stringify(withRecent(loadRecent(), entry)))
export const clearRecent = (): void => localStorage.removeItem(STORAGE_KEY)
