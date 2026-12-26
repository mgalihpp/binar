import { getJson, JupiterError } from "./jupiterApi.ts"

const FRESH_MS = 5 * 60_000
const RETRY_MS = 30_000
const TIMEOUT_MS = 10_000
const AT_ONCE = 6
const MAX_CACHED = 5_000
/** Jupiter menolak lonjakan permintaan, dan delapan per detik pun ditolak setelah sekitar 90 wallet. */
const GAP_MS = 200
const REJECTED_PAUSE_MS = 2_500

const totals = new Map<string, { readonly dueAt: number; readonly usd: number | null }>()
const pending = new Map<string, Promise<void>>()

/** Nilai semua aset wallet dalam USD. Undefined selama belum terbaca, null bila Jupiter tidak bisa menghitungnya. */
export const totalOf = (address: string): number | null | undefined => totals.get(address)?.usd

let nextTurnAt = 0
const takeTurn = async (): Promise<void> => {
  const now = Date.now()
  const at = Math.max(now, nextTurnAt)
  nextTurnAt = at + GAP_MS
  if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now))
}

/**
 * Jupiter hanya melayani satu wallet per permintaan. Yang gagal karena jaringan atau
 * ditolak tetap dianggap belum terbaca, supaya paus tidak dikira wallet kecil.
 */
const readTotal = async (address: string): Promise<void> => {
  await takeTurn()
  try {
    const found = await getJson<Readonly<Record<string, { readonly balanceValue: number }>>>("/v1/balance/value", { address }, AbortSignal.timeout(TIMEOUT_MS))
    const usd = found[address]?.balanceValue ?? null
    totals.set(address, { dueAt: Date.now() + (usd === null ? RETRY_MS : FRESH_MS), usd })
  } catch (error) {
    const status = error instanceof JupiterError ? error.status : null
    if (status === 429) nextTurnAt = Math.max(nextTurnAt, Date.now() + REJECTED_PAUSE_MS)
    // Untuk sebagian wallet, Jupiter selalu menjawab dengan error dan tidak akan pernah bisa menghitungnya.
    if (status === 400 || (status !== null && status >= 500)) totals.set(address, { dueAt: Date.now() + RETRY_MS, usd: totalOf(address) ?? null })
  }
}

const isDue = (address: string): boolean => Date.now() >= (totals.get(address)?.dueAt ?? 0)

/** Hanya membaca yang belum ada atau sudah basi. */
export const readTotals = async (addresses: ReadonlyArray<string>, onRead: () => void = () => {}): Promise<void> => {
  if (totals.size > MAX_CACHED) totals.clear()
  const queue = [...new Set(addresses)]
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let address = queue.shift(); address !== undefined; address = queue.shift()) {
      if (!isDue(address)) continue
      const read = pending.get(address) ?? readTotal(address)
      pending.set(address, read)
      await read
      pending.delete(address)
      onRead()
    }
  }))
}
