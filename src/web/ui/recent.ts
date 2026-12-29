import type { TokenSummary } from "../../domain/Report.ts"
import type { Pool, TokenInfo } from "../../domain/Pool.ts"
import { shortAddress } from "../../report/format.ts"

const STORAGE_KEY = "tideonix.recent"
const MAX_RECENT = 6

/** Hasil pencarian yang pernah dibuka. Labelnya ikut disimpan karena poolnya bisa sudah keluar dari daftar screening. */
export interface RecentSearch {
  readonly address: string
  readonly symbol: string
  readonly icon: string
  /** Pembeda untuk pool dengan nama yang sama. Kosong kalau tidak perlu. */
  readonly note: string
  /** Hanya untuk pool, supaya kedua gambar tokennya tampil. */
  readonly quote?: Pick<TokenInfo, "icon" | "symbol">
}

const hasTexts = (value: unknown, keys: ReadonlyArray<string>): boolean =>
  typeof value === "object" && value !== null && keys.every((key) => typeof (value as Record<string, unknown>)[key] === "string")

export const isRecent = (value: unknown): value is RecentSearch => {
  if (!hasTexts(value, ["address", "symbol", "icon", "note"])) return false
  const { quote } = value as { quote?: unknown }
  return quote === undefined || hasTexts(quote, ["symbol", "icon"])
}

export const recentPool = ({ address, base, name, quote }: Pool): RecentSearch =>
  ({ address, symbol: name, icon: base.icon, note: shortAddress(address), quote: { symbol: quote.symbol, icon: quote.icon } })

/** Alamat yang ditempel belum diketahui milik apa sampai laporannya datang. */
export const recentAddress = (address: string): RecentSearch => ({ address, symbol: shortAddress(address), icon: "", note: "" })

/** Mengisi nama dan gambar alamat yang tadinya belum dikenal. Yang sudah bergambar dibiarkan. */
export const identifyRecent = (recent: ReadonlyArray<RecentSearch>, address: string, { focus, token }: Pick<TokenSummary, "focus" | "token">): ReadonlyArray<RecentSearch> =>
  recent.map((entry) => {
    if (entry.address !== address || entry.icon !== "") return entry
    if (focus?.pool.address === address) return recentPool(focus.pool)
    return token === null ? entry : { ...entry, symbol: token.symbol, icon: token.icon }
  })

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
const store = (recent: ReadonlyArray<RecentSearch>): void => localStorage.setItem(STORAGE_KEY, JSON.stringify(recent))
export const saveRecent = (entry: RecentSearch): void => store(withRecent(loadRecent(), entry))
export const saveIdentity = (address: string, report: TokenSummary): void => store(identifyRecent(loadRecent(), address, report))
export const clearRecent = (): void => localStorage.removeItem(STORAGE_KEY)
