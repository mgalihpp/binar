import { type ReactNode, useState } from "react"
import { sumBySide, type TopTrader, type Trade, type Trader, WATCHED_KINDS, type WatchedKind } from "../../domain/Trade.ts"
import { compact, signed, signedPercent, usd } from "../../report/format.ts"
import { say } from "../../report/language.ts"
import { transactionUrl } from "../../report/links.ts"
import { readTopTraders, readTrades } from "../../wallets/jupiterTrades.ts"
import { LIVE_MS, usePoll } from "./data.ts"
import { findTraders } from "./findTraders.ts"
import { Choice, Menu } from "./Menu.tsx"
import { Bone, Elapsed, Icon } from "./parts.tsx"
import { TokenAlertButton } from "./AlertsSheet.tsx"
import { KIND_LABELS, sideLabel } from "../../report/trades.ts"
import { sideTone, type TradedToken, tradeMarketCapText, tradePriceText, WalletButton } from "./trader.tsx"
import { useWalletBalances } from "./walletBalances.ts"
import { Holding, WalletTotal } from "./WalletSheet.tsx"

const TOP_TRADERS_MS = 60_000
const GROUPS = ["all", ...WATCHED_KINDS] as const
type Group = typeof GROUPS[number]
const groupLabel = (group: Group): string => (group === "all" ? say("Semua wallet", "All wallets") : KIND_LABELS[group]())

const BoneRows = ({ columns }: { columns: ReadonlyArray<string> }) => (
  <>
    {Array.from({ length: 10 }, (_, row) => (
      <tr key={row} aria-hidden="true">{columns.map((className, i) => <td key={i} className={className}><Bone>$1.24K</Bone></td>)}</tr>
    ))}
  </>
)

/** Satu baris pesan di dalam tabel, supaya judul kolomnya tetap di tempat. */
const EmptyRow = ({ children }: { children: ReactNode }) => <tr><td className="empty" colSpan={10}>{children}</td></tr>
const failedText = (): string => say("Data Jupiter belum bisa dibaca. Dicoba lagi otomatis.", "Couldn't read data from Jupiter. Retrying automatically.")

interface TokenProps {
  readonly token: TradedToken
  readonly onOpen: (trader: Trader) => void
}

interface WalletCellsProps {
  readonly trader: Trader
  readonly wallets: ReturnType<typeof useWalletBalances>
  readonly priceUsd: number
  readonly onOpen: (trader: Trader) => void
}

/** Nama, total aset, dan sisa token. Di layar sempit total asetnya pindah ke bawah nama. */
const WalletCells = ({ onOpen, priceUsd, trader, wallets: { balanceOf, hasFailed, totalOf } }: WalletCellsProps) => {
  const known = { balance: balanceOf(trader.address), hasFailed }
  return (
    <>
      <td className="wallet-cell"><WalletButton trader={trader} onOpen={onOpen} /><small className="only-narrow"><WalletTotal total={totalOf(trader.address)} /></small></td>
      <td className="num wide"><WalletTotal total={totalOf(trader.address)} /></td>
      <td className="num wide"><Holding {...known} priceUsd={priceUsd} /></td>
    </>
  )
}
/** Pemilik trade ini belum terbukti, jadi aset wallet yang tercatat tidak ditampilkan supaya tidak menyesatkan. */
const UnprovenCells = ({ onOpen, trade: { ownership, trader } }: { trade: Trade; onOpen: (trader: Trader) => void }) => (
  <>
    <td className="wallet-cell">
      <WalletButton trader={trader} onOpen={onOpen} />
      <small className="muted">{ownership === "unread" ? say("Pemilik sedang diperiksa", "Checking the owner") : say("Pemilik tidak bisa dipastikan", "Owner can't be confirmed")}</small>
    </td>
    <td className="num wide muted">-</td>
    <td className="num wide muted">-</td>
  </>
)
const WalletHeads = () => <><th className="wallet-cell">Wallet</th><th className="num wide">{say("Total aset", "Assets")}</th><th className="num wide">{say("Dipegang", "Holding")}</th></>

const TradeRow = ({ supply, trade, ...wallet }: { trade: Trade; supply: number | null } & Omit<WalletCellsProps, "trader">) => {
  const tone = sideTone(trade.side)
  return (
    <tr>
      <td className="muted"><Elapsed since={trade.tradedAt} /></td>
      <td className={tone}>{sideLabel(trade.side)}</td>
      <td className={`num ${tone}`}>{usd(trade.valueUsd)}<small className="only-narrow">MC {tradeMarketCapText(trade, supply)}</small><small className="only-narrow">{tradePriceText(trade)}</small></td>
      <td className={`num wide ${tone}`}>{compact(trade.amount)}</td>
      <td className="num wide">{tradePriceText(trade)}</td>
      <td className="num wide">{tradeMarketCapText(trade, supply)}</td>
      {trade.ownership === "confirmed" ? <WalletCells trader={trade.trader} {...wallet} /> : <UnprovenCells trade={trade} onOpen={wallet.onOpen} />}
      <td className="num">
        <a className="tx-link" href={transactionUrl(trade.signature)} target="_blank" rel="noreferrer noopener" aria-label={say("Lihat transaksi di Solscan", "View transaction on Solscan")}><Icon name="external" /></a>
      </td>
    </tr>
  )
}

const Flow = ({ trades }: { trades: ReadonlyArray<Trade> }) => {
  const { buy, sell } = sumBySide(trades)
  return (
    <div className="flow">
      <span className="good">{say("Beli", "Buys")} {usd(buy)}</span>
      <span className="muted">{say(`${trades.length} trade terakhir`, `Last ${trades.length} trades`)}</span>
      <span className="bad">{say("Jual", "Sells")} {usd(sell)}</span>
      <i aria-hidden="true"><b style={{ width: `${buy + sell === 0 ? 50 : (buy / (buy + sell)) * 100}%` }} /></i>
    </div>
  )
}

const RecentTrades = ({ onOpen, token }: TokenProps) => {
  const { mint, priceUsd, supply, symbol } = token
  const [group, setGroup] = useState<Group>("all")
  const kinds: ReadonlyArray<WatchedKind> = group === "all" ? [] : [group]
  const { data, hasFailed, isLive } = usePoll(`${mint}:${group}`, LIVE_MS, (signal) => readTrades(mint, { kinds, minUsd: 0 }, findTraders, signal))
  // Baris yang sedang ditunjuk kursor tidak boleh bergeser karena ada trade baru.
  const [held, setHeld] = useState<ReadonlyArray<Trade> | null>(null)
  const trades = held ?? data
  const wallets = useWalletBalances(mint, trades?.map(({ trader }) => trader.address) ?? [])
  return (
    <section className="card trade-card">
      <header>
        <h2>{say("Trade terbaru", "Recent trades")}</h2>
        <span className={`live-mark${isLive && held === null ? "" : " paused"}`}><i />{held !== null ? say("Dijeda", "Paused") : isLive ? "Live" : say("Menyambung", "Connecting")}</span>
        <div className="trade-menus">
          <Menu
            className="trade-menu"
            label={say("Golongan wallet", "Wallet group")}
            options={GROUPS.map((key) => ({ key, content: <Choice isActive={key === group}><span>{groupLabel(key)}</span></Choice> }))}
            selected={group}
            onChoose={setGroup}
          >
            <Icon name="filter" /><span>{groupLabel(group)}</span>
          </Menu>
          <TokenAlertButton token={{ mint, symbol, icon: token.icon }} />
        </div>
      </header>
      {trades === null || trades.length === 0 ? null : <Flow trades={trades} />}
      <div
        className="trade-scroll"
        onPointerEnter={({ pointerType }) => { if (pointerType === "mouse") setHeld(data) }}
        onPointerLeave={() => setHeld(null)}
      >
        <table>
          <thead><tr><th>{say("Waktu", "Time")}</th><th>{say("Tipe", "Type")}</th><th className="num">{say("Nilai", "Value")}</th><th className="num wide">{symbol}</th><th className="num wide">{say("Harga", "Price")}</th><th className="num wide">Market cap</th><WalletHeads /><th className="num">Tx</th></tr></thead>
          <tbody>
            {trades === null
              ? hasFailed ? <EmptyRow>{failedText()}</EmptyRow> : <BoneRows columns={["", "", "num", "num wide", "num wide", "num wide", "wallet-cell", "num wide", "num wide", "num"]} />
              : trades.length === 0
              ? <EmptyRow>{say("Belum ada trade dari golongan ini.", "No trades from this group yet.")}</EmptyRow>
              : trades.map((trade) => <TradeRow key={trade.id} trade={trade} supply={supply} wallets={wallets} priceUsd={priceUsd} onOpen={onOpen} />)}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const TopTraderRow = ({ rank, row: { boughtUsd, pnlPct, pnlUsd, soldPct, soldUsd, trader }, ...wallet }: { rank: number; row: TopTrader } & Omit<WalletCellsProps, "trader">) => (
  <tr>
    <td className="muted">{rank}</td>
    <WalletCells trader={trader} {...wallet} />
    <td className="num wide">{usd(boughtUsd)}</td>
    <td className="num wide">{usd(soldUsd)}</td>
    <td className="num">{soldPct === null ? "-" : `${Math.floor(soldPct)}%`}</td>
    <td className="num good">{signed(usd(pnlUsd), pnlUsd)}<small className="wide">{signedPercent(pnlPct)}</small></td>
  </tr>
)

const TopTraders = ({ onOpen, token: { mint, priceUsd } }: TokenProps) => {
  const { data, hasFailed } = usePoll(mint, TOP_TRADERS_MS, (signal) => readTopTraders(mint, signal))
  const wallets = useWalletBalances(mint, data?.map(({ trader }) => trader.address) ?? [])
  return (
    <section className="card trade-card">
      <header><h2>{say("Top trader", "Top traders")}</h2></header>
      <div className="trade-scroll">
        <table>
          <thead><tr><th>#</th><WalletHeads /><th className="num wide">{say("Beli", "Bought")}</th><th className="num wide">{say("Jual", "Sold")}</th><th className="num">{say("Terjual", "% sold")}</th><th className="num">{say("Untung", "Profit")}</th></tr></thead>
          <tbody>
            {data === null
              ? hasFailed ? <EmptyRow>{failedText()}</EmptyRow> : <BoneRows columns={["", "wallet-cell", "num wide", "num wide", "num wide", "num wide", "num", "num"]} />
              : data.length === 0
              ? <EmptyRow>{say("Belum ada wallet yang untung.", "No profitable wallets yet.")}</EmptyRow>
              : data.map((row, i) => <TopTraderRow key={row.trader.address} rank={i + 1} row={row} wallets={wallets} priceUsd={priceUsd} onOpen={onOpen} />)}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export const TradesTab = ({ onOpen, token }: TokenProps) => (
  <>
    <RecentTrades token={token} onOpen={onOpen} />
    <TopTraders token={token} onOpen={onOpen} />
  </>
)
