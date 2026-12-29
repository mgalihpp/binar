import { isAddress } from "@solana/addresses"
import type { WalletLabel } from "../domain/Wallet.ts"

let loaded: ReadonlyMap<string, WalletLabel> | null = null
let loading: Promise<ReadonlyMap<string, WalletLabel>> | null = null
let readFromDisk: (() => Promise<ReadonlyArray<WalletLabel>>) | null = null

/** Server dan bot membaca berkas label. Browser tidak boleh mengimpor pembaca berkas itu. */
export const loadOwnLabelsFrom = (read: () => Promise<ReadonlyArray<WalletLabel>>): void => {
  readFromDisk = read
}

const indexOf = (labels: ReadonlyArray<WalletLabel>): ReadonlyMap<string, WalletLabel> =>
  new Map(labels.map((label) => [label.address, label]))

const textOf = (value: unknown): string | null => (typeof value === "string" ? value : null)

/** Jawaban `/api/labels` hanya dipercaya setelah bentuknya dicek. */
const parseLabels = (value: unknown): ReadonlyArray<WalletLabel> => {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): ReadonlyArray<WalletLabel> => {
    if (typeof item !== "object" || item === null) return []
    const raw = "address" in item ? textOf(item.address) : null
    const name = textOf("name" in item ? item.name : null)
    const kind = "kind" in item ? item.kind : null
    const source = textOf("source" in item ? item.source : null)
    if (raw === null || !isAddress(raw) || name === null || source === null) return []
    if (kind !== "kol" && kind !== "top-trader" && kind !== "exchange") return []
    const twitter = "twitter" in item ? textOf(item.twitter) : null
    const avatar = "avatar" in item ? textOf(item.avatar) : null
    const emoji = "emoji" in item ? textOf(item.emoji) : null
    return [{ address: raw, name, kind, twitter, avatar, emoji, source }]
  })
}

const load = async (): Promise<ReadonlyMap<string, WalletLabel>> => {
  if (typeof window !== "undefined") {
    const response = await fetch("/api/labels", { cache: "no-store" })
    if (!response.ok) throw new Error("labels")
    return indexOf(parseLabels(await response.json()))
  }
  if (readFromDisk === null) return new Map()
  return indexOf(await readFromDisk())
}

/** Label sendiri, dibaca sekali. Pembatalan satu daftar tidak boleh membatalkan pembacaan yang dipakai daftar lain. */
export const readOwnLabels = async (_signal: AbortSignal): Promise<ReadonlyMap<string, WalletLabel>> => {
  if (loaded !== null) return loaded
  loading ??= load().then((labels) => {
    loaded = labels
    return labels
  }).catch(() => new Map()).finally(() => {
    loading = null
  })
  return loading
}

export const ownLabelOf = (address: string): WalletLabel | null => loaded?.get(address) ?? null

export const ownLabels = (): ReadonlyMap<string, WalletLabel> => loaded ?? new Map()

/** Dipakai tes, supaya tidak bergantung pada berkas label di mesin itu. */
export const setOwnLabels = (labels: ReadonlyArray<WalletLabel>): void => {
  loaded = indexOf(labels)
}

export const resetOwnLabels = (): void => {
  loaded = null
}
