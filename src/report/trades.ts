import type { Trade, Trader, TraderKind } from "../domain/Trade.ts"
import { shortAddress } from "./format.ts"
import { say } from "./language.ts"

export const KIND_LABELS: Record<TraderKind, () => string> = {
  kol: () => "KOL",
  "smart-money": () => "Smart money",
  whale: () => "Whale",
  "top-trader": () => "Top trader",
  exchange: () => say("Bursa", "Exchange")
}

export const traderName = ({ address, name, twitter }: Trader): string => (twitter === null ? name ?? shortAddress(address) : `@${twitter}`)
export const sideLabel = (side: Trade["side"]): string => (side === "buy" ? say("Beli", "Buy") : say("Jual", "Sell"))
