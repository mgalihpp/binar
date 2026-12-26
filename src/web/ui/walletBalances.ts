import { useEffect, useState } from "react"
import { readWalletTotal } from "../../wallets/jupiterTrades.ts"
import type { WalletBalance } from "../../domain/WalletSize.ts"

const FRESH_MS = 15_000
const MAX_CACHED = 2_000

const cached = new Map<string, { readonly readAt: number; readonly balance: WalletBalance }>()
const pending = new Set<string>()

const readDue = async (mint: string, addresses: ReadonlyArray<string>): Promise<void> => {
  const keyOf = (address: string) => `${mint}:${address}`
  const due = [...new Set(addresses)].filter((address) =>
    !pending.has(keyOf(address)) && Date.now() - (cached.get(keyOf(address))?.readAt ?? 0) >= FRESH_MS
  )
  if (due.length === 0) return
  for (const address of due) pending.add(keyOf(address))
  try {
    const response = await fetch(`/api/wallets?${new URLSearchParams({ mint, addresses: due.join(",") })}`)
    if (!response.ok) throw new Error(String(response.status))
    if (cached.size > MAX_CACHED) cached.clear()
    for (const balance of await response.json() as ReadonlyArray<WalletBalance>) {
      cached.set(keyOf(balance.address), { readAt: Date.now(), balance })
    }
  } finally {
    for (const address of due) pending.delete(keyOf(address))
  }
}

const TOTAL_FRESH_MS = 5 * 60_000
const TOTAL_RETRY_MS = 30_000
const TOTAL_TIMEOUT_MS = 10_000
const TOTALS_AT_ONCE = 4

/** Null berarti Jupiter tidak bisa menghitungnya. */
const totals = new Map<string, { readonly dueAt: number; readonly usd: number | null }>()
const pendingTotals = new Set<string>()

const readTotals = async (addresses: ReadonlyArray<string>, onRead: () => void): Promise<void> => {
  const queue = [...new Set(addresses)].filter((address) => !pendingTotals.has(address) && Date.now() >= (totals.get(address)?.dueAt ?? 0))
  for (const address of queue) pendingTotals.add(address)
  if (totals.size > MAX_CACHED) totals.clear()
  await Promise.all(Array.from({ length: TOTALS_AT_ONCE }, async () => {
    for (let address = queue.shift(); address !== undefined; address = queue.shift()) {
      const usd = await readWalletTotal(address, AbortSignal.timeout(TOTAL_TIMEOUT_MS)).catch(() => null)
      totals.set(address, { dueAt: Date.now() + (usd === null ? TOTAL_RETRY_MS : TOTAL_FRESH_MS), usd })
      pendingTotals.delete(address)
      onRead()
    }
  }))
}

interface WalletBalances {
  readonly balanceOf: (address: string) => WalletBalance | null
  /** Nilai semua aset. Undefined selama belum terbaca, null bila tidak bisa dihitung. */
  readonly totalOf: (address: string) => number | null | undefined
  readonly hasFailed: boolean
}

/** Saldo wallet yang sedang tampil. Hanya yang baru atau sudah basi yang dibaca ulang. */
export const useWalletBalances = (mint: string, addresses: ReadonlyArray<string>): WalletBalances => {
  const [{ hasFailed }, settle] = useState({ hasFailed: false })
  const wanted = addresses.join()
  useEffect(() => {
    if (wanted === "") return
    let isActive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const next = async () => {
      void readTotals(wanted.split(","), () => { if (isActive) settle((state) => ({ ...state })) })
      const failed = await readDue(mint, wanted.split(",")).then(() => false, () => true)
      if (!isActive) return
      settle({ hasFailed: failed })
      timer = setTimeout(next, FRESH_MS)
    }
    void next()
    return () => {
      isActive = false
      clearTimeout(timer)
    }
  }, [mint, wanted])
  return { balanceOf: (address) => cached.get(`${mint}:${address}`)?.balance ?? null, totalOf: (address) => totals.get(address)?.usd, hasFailed }
}
