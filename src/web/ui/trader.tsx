import type { Trade, Trader } from "../../domain/Trade.ts"
import { KIND_LABELS, traderName } from "../../report/trades.ts"

export const KindBadges = ({ trader }: { trader: Trader }) => (
  <>{trader.kinds.map((kind) => <span key={kind} className={`kind-badge ${kind}`}>{KIND_LABELS[kind]()}</span>)}</>
)

/** Namanya membuka rincian wallet tanpa meninggalkan halaman. */
export const WalletButton = ({ onOpen, trader }: { trader: Trader; onOpen: (trader: Trader) => void }) => (
  <span className="trader">
    <button type="button" className="wallet-name" title={trader.address} onClick={() => onOpen(trader)}>{traderName(trader)}</button>
    <KindBadges trader={trader} />
  </span>
)

export const sideTone = (side: Trade["side"]): string => (side === "buy" ? "good" : "bad")
