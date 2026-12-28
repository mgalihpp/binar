import { getJson, JupiterError } from "./jupiterApi.ts"
import type { Priority } from "./jupiterPace.ts"

const FRESH_MS = 15 * 60_000
const RETRY_MS = 30_000
/** Termasuk menunggu giliran. */
const TIMEOUT_MS = 60_000
const AT_ONCE = 6
const MAX_CACHED = 5_000

interface Total {
  readonly dueAt: number
  readonly usd: number | null
}

const SAVED_KEY = "tideonix.walletTotals"
const MAX_SAVED = 500
const SAVE_DELAY_MS = 1_000
/** Kosong di bot dan server. */
const storage = typeof localStorage === "undefined" ? null : localStorage

const readSaved = (): ReadonlyArray<readonly [string, Total]> => {
  try {
    return JSON.parse(storage?.getItem(SAVED_KEY) ?? "[]")
  } catch {
    return []
  }
}

/** Nilai tersimpan yang sudah basi tetap tampil selama yang baru dibaca. */
const totals = new Map(readSaved())
let saving: ReturnType<typeof setTimeout> | undefined
const save = (): void => {
  if (storage === null) return
  saving ??= setTimeout(() => {
    saving = undefined
    try {
      storage.setItem(SAVED_KEY, JSON.stringify([...totals].filter(([, { usd }]) => usd !== null).slice(-MAX_SAVED)))
    } catch {
      // Penyimpanan penuh atau diblokir hanya menghilangkan percepatan ini.
    }
  }, SAVE_DELAY_MS)
}
const pending = new Map<string, Promise<void>>()

/** Nilai semua aset wallet dalam USD. Undefined selama belum terbaca, null bila Jupiter tidak bisa menghitungnya. */
export const totalOf = (address: string): number | null | undefined => totals.get(address)?.usd

/**
 * Jupiter hanya melayani satu wallet per permintaan. Yang gagal karena jaringan atau
 * ditolak tetap dianggap belum terbaca, supaya paus tidak dikira wallet kecil.
 */
const readTotal = async (address: string, priority: Priority): Promise<void> => {
  try {
    const found = await getJson<Readonly<Record<string, { readonly balanceValue: number }>>>("/v1/balance/value", { address }, AbortSignal.timeout(TIMEOUT_MS), priority)
    const usd = found[address]?.balanceValue ?? null
    totals.set(address, { dueAt: Date.now() + (usd === null ? RETRY_MS : FRESH_MS), usd })
    save()
  } catch (error) {
    const status = error instanceof JupiterError ? error.status : null
    // Untuk sebagian wallet, Jupiter selalu menjawab dengan error dan tidak akan pernah bisa menghitungnya.
    if (status === 400 || (status !== null && status >= 500)) totals.set(address, { dueAt: Date.now() + RETRY_MS, usd: totalOf(address) ?? null })
  }
}

const isDue = (address: string): boolean => Date.now() >= (totals.get(address)?.dueAt ?? 0)

/** Hanya membaca yang belum ada atau sudah basi. */
export const readTotals = async (addresses: ReadonlyArray<string>, onRead: () => void = () => {}, priority: Priority = "background"): Promise<void> => {
  if (totals.size > MAX_CACHED) totals.clear()
  const queue = [...new Set(addresses)]
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let address = queue.shift(); address !== undefined; address = queue.shift()) {
      if (!isDue(address)) continue
      const read = pending.get(address) ?? readTotal(address, priority)
      pending.set(address, read)
      await read
      pending.delete(address)
      onRead()
    }
  }))
}
