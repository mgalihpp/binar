import { feePayerApp, type Trade, type Trader, type TraderKind, type WatchedGroup } from "../domain/Trade.ts"
import { shortAddress } from "./format.ts"
import { say } from "./language.ts"

export const KIND_LABELS: Record<TraderKind, () => string> = {
  kol: () => "KOL",
  "smart-money": () => "Smart money",
  whale: () => "Whale",
  "top-trader": () => "Top trader",
  exchange: () => say("Bursa", "Exchange")
}

export const groupLabel = (group: WatchedGroup): string => (group === "regular" ? say("Trader biasa", "Regular traders") : KIND_LABELS[group]())

export const traderName = ({ address, name, twitter }: Trader): string => {
  const app = feePayerApp(address)
  if (app !== null) return say(`Pengguna ${app}`, `${app} user`)
  // Nama catatan sendiri tetap tampil, meski wallet itu juga punya akun X.
  if (name !== null && name !== twitter && name !== `@${twitter ?? ""}`) return name
  return twitter === null ? name ?? shortAddress(address) : `@${twitter}`
}
export const sideLabel = (side: Trade["side"]): string => (side === "buy" ? say("Beli", "Buy") : say("Jual", "Sell"))
