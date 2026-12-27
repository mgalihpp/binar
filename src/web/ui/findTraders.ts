import type { FindTraders, WalletRelays } from "../../domain/Trade.ts"

export const findTraders: FindTraders = async (mint, signatures, signal) => {
  const response = await fetch(`/api/traders?${new URLSearchParams({ mint, signatures: signatures.join(",") })}`, { signal })
  if (!response.ok) throw new Error(String(response.status))
  return await response.json()
}

const RELAYS_FRESH_MS = 20_000
const RELAYS_TIMEOUT_MS = 10_000
/** Pencarian perantara membaca Solana dan bisa lama, jadi daftar trade hanya menunggunya sebentar. */
const RELAYS_WAIT_MS = 200

export const NO_RELAYS: WalletRelays = { relays: [], signatures: [] }

let latest: { readonly key: string; readonly dueAt: number; readonly found: WalletRelays } | null = null
let pending: { readonly key: string; readonly read: Promise<void> } | null = null

const readRelays = async (key: string, mint: string, wallet: string): Promise<void> => {
  const known = latest?.key === key ? latest.found : NO_RELAYS
  const found = await fetch(`/api/relays?${new URLSearchParams({ mint, wallet })}`, { signal: AbortSignal.timeout(RELAYS_TIMEOUT_MS) })
    .then(async (response): Promise<WalletRelays> => (response.ok ? await response.json() : known))
    .catch(() => known)
  if (pending?.key !== key) return
  latest = { key, dueAt: Date.now() + RELAYS_FRESH_MS, found }
  pending = null
}

/** Null selama masih dicari. Hanya satu wallet yang dibuka sekaligus, dan kegagalannya tidak boleh menahan daftar trade. */
export const findRelays = async (mint: string, wallet: string): Promise<WalletRelays | null> => {
  const key = `${mint}:${wallet}`
  if (latest?.key !== key || Date.now() >= latest.dueAt) {
    if (pending?.key !== key) pending = { key, read: readRelays(key, mint, wallet) }
    if (latest?.key !== key) await Promise.race([pending.read, new Promise((resolve) => setTimeout(resolve, RELAYS_WAIT_MS))])
  }
  return latest?.key === key ? latest.found : null
}
