import { useCallback, useSyncExternalStore } from "react"
import type { Pool } from "../../domain/Pool.ts"
import { say } from "../../report/language.ts"
import { isRecent, recentPool, type RecentSearch } from "./recent.ts"

const STORAGE_KEY = "tideonix.watchlist"
/** Di bawah batas alamat per permintaan di server. */
export const MAX_WATCHED = 50

/** Nama dan gambarnya ikut disimpan, supaya pool tetap dikenali walau datanya sedang tidak ada. */
export type Watched = RecentSearch

export const parseWatchlist = (json: string | null): ReadonlyArray<Watched> => {
  try {
    const stored: unknown = JSON.parse(json ?? "[]")
    return Array.isArray(stored) ? stored.filter(isRecent).slice(0, MAX_WATCHED) : []
  } catch {
    return []
  }
}

/** Yang terbaru di depan. Daftar yang penuh tidak membuang isinya, karena bisa jadi itu pool yang posisinya masih terbuka. */
export const toggled = (watchlist: ReadonlyArray<Watched>, entry: Watched): ReadonlyArray<Watched> => {
  if (watchlist.some(({ address }) => address === entry.address)) return watchlist.filter(({ address }) => address !== entry.address)
  return watchlist.length >= MAX_WATCHED ? watchlist : [entry, ...watchlist]
}

let saved: string | null = null
let watchlist: ReadonlyArray<Watched> = []
/** Selalu dibaca dari penyimpanan, supaya perubahan dari tab lain tidak tertimpa. */
const read = (): ReadonlyArray<Watched> => {
  const json = localStorage.getItem(STORAGE_KEY)
  if (json !== saved) {
    saved = json
    watchlist = parseWatchlist(json)
  }
  return watchlist
}

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  // Event storage hanya datang dari tab lain.
  addEventListener("storage", listener)
  return () => {
    listeners.delete(listener)
    removeEventListener("storage", listener)
  }
}

export const useWatchlist = (): ReadonlyArray<Watched> => useSyncExternalStore(subscribe, read)

export const toggleWatched = (entry: Watched): void => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(toggled(read(), entry)))
  for (const listener of listeners) listener()
}

/**
 * Untuk tombol yang menyimpan atau menghapus satu pool.
 * Snapshot-nya nilai turunan pool ini saja, jadi perubahan watchlist lain tidak me-render ulang tombol ini.
 */
export const useWatchToggle = (pool: Pool) => {
  const status = useSyncExternalStore(subscribe, () => {
    const entries = read()
    const isWatched = entries.some(({ address }) => address === pool.address)
    return `${isWatched}:${!isWatched && entries.length >= MAX_WATCHED}`
  })
  const [watched, full] = status.split(":")
  const isWatched = watched === "true"
  const isFull = full === "true"
  const label = isWatched
    ? say("Hapus dari watchlist", "Remove from watchlist")
    : isFull
      ? say(`Watchlist penuh, maksimal ${MAX_WATCHED} pool`, `Watchlist is full, ${MAX_WATCHED} pools max`)
      : say("Simpan ke watchlist", "Save to watchlist")
  const toggle = useCallback(() => toggleWatched(recentPool(pool)), [pool])
  return { isFull, isWatched, label, toggle }
}
