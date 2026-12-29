import { useState } from "react"
import { type Trade, type Trader, tradeMarketCap, tradePrice } from "../../domain/Trade.ts"
import { price, usd } from "../../report/format.ts"
import { KIND_LABELS, traderName } from "../../report/trades.ts"

/** Foto profil X, atau emoji catatan bila fotonya tidak ada. */
export const WalletFace = ({ avatar, emoji }: { avatar: string | null; emoji: string | null }) => {
  const [failed, setFailed] = useState(false)
  const src = avatar ?? null
  const mark = emoji ?? null
  if (src !== null && !failed) {
    return <img className="wallet-face" src={src} alt="" onError={() => setFailed(true)} />
  }
  return mark === null ? null : <span className="wallet-face emoji" aria-hidden="true">{mark}</span>
}

export const KindBadges = ({ trader }: { trader: Trader }) => (
  <>{trader.kinds.map((kind) => <span key={kind} className={`kind-badge ${kind}`}>{KIND_LABELS[kind]()}</span>)}</>
)

/** Namanya membuka rincian wallet tanpa meninggalkan halaman. */
export const WalletButton = ({ onOpen, trader }: { trader: Trader; onOpen: (trader: Trader) => void }) => (
  <span className="trader">
    <WalletFace avatar={trader.avatar ?? null} emoji={trader.emoji ?? null} />
    <button type="button" className="wallet-name" title={trader.address} onClick={() => onOpen(trader)}>{traderName(trader)}</button>
    <KindBadges trader={trader} />
  </span>
)

/** Token yang sedang dibuka laporannya. */
export interface TradedToken {
  readonly mint: string
  readonly symbol: string
  readonly icon: string
  readonly priceUsd: number
  /** Null bila market cap-nya tidak diketahui. */
  readonly supply: number | null
}

export const tradePriceText = (trade: Trade): string => {
  const priceUsd = tradePrice(trade)
  return priceUsd === null ? "-" : `$${price(priceUsd)}`
}
export const tradeMarketCapText = (trade: Trade, supply: number | null): string => {
  const marketCap = tradeMarketCap(trade, supply)
  return marketCap === null ? "-" : usd(marketCap)
}

export const sideTone = (side: Trade["side"]): string => (side === "buy" ? "good" : "bad")
