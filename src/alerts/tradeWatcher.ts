import { type FindTraders, observe, type Watch } from "../domain/Trade.ts"
import type { AlertRule, TradeAlert } from "../domain/TradeAlert.ts"
import { readTrades } from "../wallets/jupiterTrades.ts"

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
      const { fresh, watch } = observe(watches.get(mint) ?? null, `${kinds.join()}:${minUsd}`, await readTrades(mint, { kinds, minUsd }, findTraders, signal))
      watches.set(mint, watch)
      return fresh.filter(({ side }) => sides.includes(side)).map((trade) => ({ mint, symbol, icon, trade }))
    }))
    return checks.flatMap((check) => (check.status === "fulfilled" ? check.value : []))
  }
}
