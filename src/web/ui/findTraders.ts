import type { FindTraders } from "../../domain/Trade.ts"

export const findTraders: FindTraders = async (mint, signatures, signal) => {
  const response = await fetch(`/api/traders?${new URLSearchParams({ mint, signatures: signatures.join(",") })}`, { signal })
  if (!response.ok) throw new Error(String(response.status))
  return await response.json()
}

const RELAYS_FRESH_MS = 20_000
const RELAYS_TIMEOUT_MS = 10_000
let latest: { readonly key: string; readonly dueAt: number; readonly relays: ReadonlyArray<string> } | null = null

/** Hanya satu wallet yang dibuka sekaligus. Kegagalannya tidak boleh menahan daftar trade. */
export const findRelays = async (mint: string, wallet: string, signal: AbortSignal): Promise<ReadonlyArray<string>> => {
  const key = `${mint}:${wallet}`
  const known = latest?.key === key ? latest : null
  if (known !== null && Date.now() < known.dueAt) return known.relays
  try {
    const response = await fetch(`/api/relays?${new URLSearchParams({ mint, wallet })}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(RELAYS_TIMEOUT_MS)]) })
    if (!response.ok) throw new Error(String(response.status))
    const relays: ReadonlyArray<string> = await response.json()
    latest = { key, dueAt: Date.now() + RELAYS_FRESH_MS, relays }
    return relays
  } catch {
    signal.throwIfAborted()
    return known?.relays ?? []
  }
}
