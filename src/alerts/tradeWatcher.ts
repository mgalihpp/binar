import { type FindTraders, isInGroup, observe, type Watch } from "../domain/Trade.ts"
import type { AlertRule, TradeAlert } from "../domain/TradeAlert.ts"
import { scanGroup } from "../wallets/jupiterTrades.ts"

const ALERT_DEPTH = 90

/**
 * Dipakai browser dan bot Telegram. Token yang gagal dibaca dilewati, dan
 * trade-nya tetap diberi alert pada pembacaan berikutnya.
 */
export const makeTradeWatcher = (findTraders: FindTraders) => {
  const watches = new Map<string, Watch>()
  return async (rules: ReadonlyArray<AlertRule>, signal: AbortSignal): Promise<ReadonlyArray<TradeAlert>> => {
    const active = rules.filter(({ isOn }) => isOn)
    for (const mint of watches.keys()) {
      if (!active.some((rule) => rule.mint === mint)) watches.delete(mint)
    }
    const checks = await Promise.allSettled(active.map(async ({ icon, kinds, minUsd, mint, sides, symbol }): Promise<ReadonlyArray<TradeAlert>> => {
      const key = `${kinds.join()}:${minUsd}`
      const { checked, remaining } = await scanGroup(mint, { groups: kinds, minUsd, depth: ALERT_DEPTH }, findTraders, signal)
      const previous = watches.get(mint) ?? null
      // Titik awal harus lengkap. Kalau tidak, trade lama yang baru terbaca belakangan dikira baru.
      if (previous?.key !== key && remaining > 0) return []
      const { fresh, watch } = observe(previous, key, checked)
      watches.set(mint, watch)
      return fresh.filter((trade) => sides.includes(trade.side) && isInGroup(kinds)(trade)).map((trade) => ({ mint, symbol, icon, trade }))
    }))
    return checks.flatMap((check) => (check.status === "fulfilled" ? check.value : []))
  }
}
