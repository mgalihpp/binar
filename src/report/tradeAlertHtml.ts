import type { TradeAlert } from "../domain/TradeAlert.ts"
import { usd } from "./format.ts"
import { say } from "./language.ts"
import { accountUrl, transactionUrl, xUrl } from "./links.ts"
import { escapeHtml } from "./telegramHtml.ts"
import { groupLabel, KIND_LABELS, sideLabel, traderName } from "./trades.ts"

const MAX_TRADES_PER_MESSAGE = 5

/** Telegram menampilkan jamnya menurut zona waktu pembaca. Isi tag hanya cadangan untuk aplikasi lama. */
const clock = (time: number): string =>
  `<tg-time unix="${Math.floor(time / 1000)}" format="T">${new Date(time).toISOString().slice(11, 19)} UTC</tg-time>`

/** Dipakai bot Telegram dan web, supaya pesan alert keduanya sama. */
export const tradeAlertHtml = (symbol: string, alerts: ReadonlyArray<TradeAlert>): string => {
  const rows = alerts.slice(0, MAX_TRADES_PER_MESSAGE).map(({ trade: { side, signature, tradedAt, trader, valueUsd } }) => {
    const profile = trader.twitter === null ? accountUrl(trader.address) : xUrl(trader.twitter)
    const kinds = trader.kinds.length === 0 ? groupLabel("regular") : trader.kinds.map((kind) => KIND_LABELS[kind]()).join(", ")
    return `<p>${side === "buy" ? "🟢" : "🔴"} <b>${sideLabel(side)} <a href="${transactionUrl(signature)}">${usd(valueUsd)}</a> ${escapeHtml(symbol)}</b></p><p><a href="${escapeHtml(profile)}">${escapeHtml(traderName(trader))}</a>, ${kinds}, ${clock(tradedAt)}</p>`
  })
  const hidden = alerts.length - rows.length
  return rows.join("") + (hidden > 0 ? `<p>${say(`Dan ${hidden} trade lain.`, `And ${hidden} more trades.`)}</p>` : "")
}
