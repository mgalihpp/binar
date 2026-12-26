import { useEffect, useState } from "react"
import { readTotals, totalOf } from "../../wallets/walletTotals.ts"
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
  return { balanceOf: (address) => cached.get(`${mint}:${address}`)?.balance ?? null, totalOf, hasFailed }
}
