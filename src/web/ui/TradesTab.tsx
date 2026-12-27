import { type ReactNode, useState } from "react"
import { memoLocalized as memo } from "./language.tsx"
import { isInGroup, sumBySide, type TopTrader, type Trade, type Trader, WATCHED_GROUPS } from "../../domain/Trade.ts"
import { withWhale } from "../../domain/WalletSize.ts"
import { compact, signed, signedPercent, usd } from "../../report/format.ts"
import { say } from "../../report/language.ts"
import { transactionUrl } from "../../report/links.ts"
import { tradeStream } from "../../wallets/jupiterStream.ts"
import { GROUP_DEPTH, type GroupScan, isSearchDone, readTopTraders, readTrades, scanGroup } from "../../wallets/jupiterTrades.ts"
import { readTotals } from "../../wallets/walletTotals.ts"
import { LIVE_MS, usePoll } from "./data.ts"
import { findTraders } from "./findTraders.ts"
import { Choice, Menu } from "./Menu.tsx"
import { Entrants } from "./Entrants.tsx"
import { Bone, Elapsed, Icon } from "./parts.tsx"
import { TokenAlertButton } from "./AlertsSheet.tsx"
import { groupLabel, sideLabel } from "../../report/trades.ts"
import { sideTone, type TradedToken, tradeMarketCapText, tradePriceText, WalletButton } from "./trader.tsx"
import { useWalletBalances } from "./walletBalances.ts"
import { Holding, WalletTotal } from "./WalletSheet.tsx"

const TOP_TRADERS_MS = 60_000
const BIG_BUY_USD = 500
const GROUPS = ["all", ...WATCHED_GROUPS] as const
type Group = typeof GROUPS[number]
const choiceLabel = (group: Group): string => (group === "all" ? say("Semua wallet", "All wallets") : groupLabel(group))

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
      <td className="wallet-cell"><WalletButton trader={withWhale(trader, totalOf(trader.address))} onOpen={onOpen} /><small className="only-narrow"><WalletTotal total={totalOf(trader.address)} /></small></td>
      <td className="num wide"><WalletTotal total={totalOf(trader.address)} /></td>
      <td className="num wide"><Holding {...known} priceUsd={priceUsd} /></td>
    </>
  )
}
/** Pemilik trade ini belum terbukti, jadi aset wallet yang tercatat tidak ditampilkan supaya tidak menyesatkan. */
const UnprovenCells = ({ onOpen, trade: { ownership, trader } }: { trade: Trade; onOpen: (trader: Trader) => void }) => (
  <>
    <td className="wallet-cell unproven">
      <WalletButton trader={trader} onOpen={onOpen} />
      <small className="muted">{ownership === "unread" ? say("Pemilik sedang diperiksa", "Checking the owner") : say("Pemilik tidak bisa dipastikan", "Owner can't be confirmed")}</small>
    </td>
    <td className="wide" />
    <td className="wide" />
  </>
)
const WalletHeads = () => <><th className="wallet-cell">Wallet</th><th className="num wide">{say("Total aset", "Assets")}</th><th className="num wide">{say("Dipegang", "Holding")}</th></>

const TradeRow = ({ supply, trade, ...wallet }: { trade: Trade; supply: number | null } & Omit<WalletCellsProps, "trader">) => {
  const tone = sideTone(trade.side)
  const isBigBuy = trade.side === "buy" && trade.valueUsd >= BIG_BUY_USD
  return (
    <tr className={isBigBuy ? "big-buy-row" : undefined}>
      <td className="muted"><Elapsed since={trade.tradedAt} /></td>
      <td className={tone}>{sideLabel(trade.side)}</td>
      <td className={`num ${tone}${isBigBuy ? " big-buy" : ""}`}>{isBigBuy ? <b>{usd(trade.valueUsd)}</b> : usd(trade.valueUsd)}<small className="only-narrow">MC {tradeMarketCapText(trade, supply)}</small><small className="only-narrow">{tradePriceText(trade)}</small></td>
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

const progressOf = ({ checked, remaining, unsized }: GroupScan) => {
  const done = checked.length + unsized
  return { done, total: done + remaining }
}

/** Null berarti bacaan pertama belum datang, jadi jumlahnya belum diketahui. */
const SearchProgress = ({ found, group, scan }: { found: number; group: Group; scan: GroupScan | null }) => {
  const progress = scan === null ? null : progressOf(scan)
  const name = choiceLabel(group)
  return (
    <div className="search-progress">
      <p><i className="spinner" aria-hidden="true" /><b>{say(`Mencari ${name}`, `Searching for ${name}`)}</b><span className="muted">{progress === null ? say("Mengambil trade", "Loading trades") : say(`${progress.done} dari ${progress.total} trade`, `${progress.done} of ${progress.total} trades`)}</span></p>
      <div className={`track${progress === null ? " unknown" : ""}`} role="progressbar" aria-label={say(`Mencari ${name}`, `Searching for ${name}`)} aria-valuemin={0} aria-valuemax={progress?.total} aria-valuenow={progress?.done}>
        <b style={progress === null ? undefined : { width: `${Math.max(4, (progress.done / progress.total) * 100)}%` }} />
      </div>
      <small className="muted">{found === 0 ? say("Pemilik setiap trade diperiksa satu per satu. Token yang ramai bisa butuh sekitar satu menit.", "Checking who owns each trade, one by one. Busy tokens can take about a minute.") : say(`${found} trade ketemu sejauh ini.`, `${found} trades found so far.`)}</small>
    </div>
  )
}

const FlowBones = () => <div className="flow" aria-hidden="true"><Bone>Beli $1.24K</Bone><Bone>30 trade</Bone><Bone>Jual $1.24K</Bone><i className="bone" /></div>

/** Daftar yang kosong tidak boleh dikira pasti kosong selama pemeriksaannya belum selesai. */
const ScanNote = ({ scan: { depth, remaining, since, unsized } }: { scan: GroupScan }) => (
  <p className="scan-note muted">
    {since === null ? null : <>{say(`Dicari di ${depth} trade terakhir, sejak `, `Searched the last ${depth} trades, since `)}<Elapsed since={since} />{say(" lalu.", " ago.")}</>}
    {unsized === 0 ? null : say(` ${unsized} trade tidak masuk karena total aset wallet-nya tidak bisa dihitung.`, ` ${unsized} trades are left out because the wallet's assets can't be calculated.`)}
    {remaining === 0 ? null : say(` Masih memeriksa ${remaining} trade lagi.`, ` Still checking ${remaining} more.`)}
  </p>
)

const TRADE_COLUMNS = ["", "", "num", "num wide", "num wide", "num wide", "wallet-cell", "num wide", "num wide", "num"]

const RecentTrades = ({ onOpen, token }: TokenProps) => {
  const { mint, priceUsd, supply, symbol } = token
  const [{ group, startedAt }, setSearch] = useState<{ readonly group: Group; readonly startedAt: number }>({ group: "all", startedAt: 0 })
  const setGroup = (next: Group) => setSearch({ group: next, startedAt: Date.now() })
  const { data, hasFailed, isLive } = usePoll(`${mint}:${group}`, LIVE_MS, async (signal): Promise<{ readonly trades: ReadonlyArray<Trade>; readonly scan: GroupScan | null }> => {
    if (group === "all") return { trades: await readTrades(mint, findTraders, signal, (addresses) => void readTotals(addresses)), scan: null }
    const scan = await scanGroup(mint, { groups: [group], minUsd: 0, depth: GROUP_DEPTH }, findTraders, signal)
    return { trades: scan.checked.filter(isInGroup([group])), scan }
  }, (wake) => tradeStream.watch(mint, wake))
  // Baris yang sedang ditunjuk kursor tidak boleh bergeser karena ada trade baru.
  const [held, setHeld] = useState<ReadonlyArray<Trade> | null>(null)
  const trades = held ?? data?.trades ?? null
  const scan = data?.scan ?? null
  // Setelah pencarian selesai, trade baru yang ramai tidak memunculkan lagi tampilan pencarian.
  const key = `${mint}:${group}`
  const [finishedKey, setFinishedKey] = useState<string | null>(null)
  const isLooking = group !== "all" && finishedKey !== key && (scan === null ? !hasFailed : !isSearchDone(scan, startedAt, Date.now()))
  if (scan !== null && !isLooking && finishedKey !== key) setFinishedKey(key)
  const isLoading = isLooking || (trades === null && !hasFailed)
  const isEmpty = !isLoading && trades?.length === 0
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
            options={GROUPS.map((key) => ({ key, content: <Choice isActive={key === group}><span>{choiceLabel(key)}</span></Choice> }))}
            selected={group}
            onChoose={setGroup}
          >
            <Icon name="filter" /><span>{choiceLabel(group)}</span>
          </Menu>
          <TokenAlertButton token={{ mint, symbol, icon: token.icon }} />
        </div>
      </header>
      {isEmpty
        ? (
          <div className="no-trades">
            <b>{scan === null ? say("Belum ada trade", "No trades yet") : say(`Tidak ada trade ${choiceLabel(group)}`, `No ${choiceLabel(group)} trades`)}</b>
            {scan === null ? null : <ScanNote scan={scan} />}
            {group === "all" ? null : <button type="button" className="button" onClick={() => setGroup("all")}>{say("Lihat semua wallet", "Show all wallets")}</button>}
          </div>
        )
        : null}
      <div hidden={isEmpty} className={`trade-status${isLoading ? " loading" : ""}${group === "all" ? "" : " of-group"}`}>
        {isLooking
          ? <SearchProgress group={group} scan={scan} found={trades?.length ?? 0} />
          : (
            <>
              {scan === null ? null : <ScanNote scan={scan} />}
              {trades === null ? hasFailed ? null : <FlowBones /> : trades.length === 0 ? null : <Flow trades={trades} />}
            </>
          )}
      </div>
      <div
        hidden={isEmpty}
        className={`trade-scroll${isLoading ? " loading" : ""}`}
        onPointerEnter={({ pointerType }) => { if (pointerType === "mouse") setHeld(data?.trades ?? null) }}
        onPointerLeave={() => setHeld(null)}
      >
        <table className="recent-table">
          <thead><tr><th>{say("Waktu", "Time")}</th><th>{say("Tipe", "Type")}</th><th className="num">{say("Nilai", "Value")}</th><th className="num wide">{symbol}</th><th className="num wide">{say("Harga", "Price")}</th><th className="num wide">Market cap</th><WalletHeads /><th className="num">Tx</th></tr></thead>
          <tbody>
            {trades === null
              ? hasFailed ? <EmptyRow>{failedText()}</EmptyRow> : <BoneRows columns={TRADE_COLUMNS} />
              : trades.length === 0
              ? <BoneRows columns={TRADE_COLUMNS} />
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
  const wallets = useWalletBalances(mint, data?.map(({ trader }) => trader.address) ?? [], "later")
  return (
    <section className="card trade-card">
      <header><h2>{say("Top trader", "Top traders")}</h2></header>
      <div className={`trade-scroll${data === null && !hasFailed ? " loading" : ""}`}>
        <table className="top-table">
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

export const TradesTab = memo(({ onOpen, token }: TokenProps) => (
  <>
    <Entrants token={token} onOpen={onOpen} />
    <RecentTrades token={token} onOpen={onOpen} />
    <TopTraders token={token} onOpen={onOpen} />
  </>
))
