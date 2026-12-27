import { useState } from "react"
import { type Trader, WATCHED_KINDS } from "../../domain/Trade.ts"
import { withWhale } from "../../domain/WalletSize.ts"
import { day, usd } from "../../report/format.ts"
import { say } from "../../report/language.ts"
import { KIND_LABELS } from "../../report/trades.ts"
import { type Entrant, type EntrantHistory, HISTORY_MIN_USD, readEntrants, watchEntrants } from "../../wallets/jupiterHistory.ts"
import { usePoll } from "./data.ts"
import { findTraders } from "./findTraders.ts"
import { Choice, Menu } from "./Menu.tsx"
import { Bone, Elapsed, Icon } from "./parts.tsx"
import { type TradedToken, WalletButton } from "./trader.tsx"
import { useWalletBalances } from "./walletBalances.ts"
import { Holding } from "./WalletSheet.tsx"

const STEP_MS = 1_000
const ROWS = 50
const DATED_AFTER_MS = 30 * 86_400_000
const FILTERS = ["all", ...WATCHED_KINDS] as const
type Filter = typeof FILTERS[number]
const filterLabel = (filter: Filter): string => (filter === "all" ? say("Semua golongan", "All groups") : KIND_LABELS[filter]())

const coverage = ({ gap, isLoading }: EntrantHistory): string => {
  if (gap === null) return say("Lengkap sejak trade pertama.", "Complete since the first trade.")
  const read = gap.from === 0 ? say("Baru sebagian yang terbaca.", "Only part has been read.") : say(`Terbaca dari awal sampai ${day(gap.from)}, lalu dari ${day(gap.to)} sampai sekarang.`, `Read from the start to ${day(gap.from)}, then from ${day(gap.to)} to now.`)
  return `${read} ${isLoading ? say("Sisanya masih dimuat.", "Still loading the rest.") : say("Di antaranya terlalu ramai untuk dibaca semua.", "There are too many trades in between to read them all.")}`
}

/** Tanda + berarti bisa jadi masuknya lebih awal dari itu. */
const FirstEntry = ({ entrant: { firstAt, isFirstKnown } }: { entrant: Entrant }) => (
  <span title={isFirstKnown ? undefined : say("Bisa jadi masuk lebih awal dari ini", "May have entered earlier than this")}>
    {Date.now() - firstAt > DATED_AFTER_MS ? day(firstAt) : <Elapsed since={firstAt} />}{isFirstKnown ? "" : "+"}
  </span>
)

interface EntrantsProps {
  readonly token: TradedToken
  readonly onOpen: (trader: Trader) => void
}

/** Siapa saja dari golongan yang dipantau yang pernah masuk ke token ini, satu baris per wallet. */
export const Entrants = ({ onOpen, token: { mint, priceUsd } }: EntrantsProps) => {
  const { data, hasFailed } = usePoll(mint, STEP_MS, (signal) => readEntrants(mint, findTraders, signal), () => watchEntrants(mint))
  const [filter, setFilter] = useState<Filter>("all")
  const [isNewestFirst, setIsNewestFirst] = useState(false)
  const [limit, setLimit] = useState(ROWS)
  const all = data?.entrants ?? []
  const inFilter = (kind: Filter) => (kind === "all" ? all : all.filter(({ trader }) => trader.kinds.includes(kind)))
  const countOf = (kind: Filter): string => (data === null ? "" : String(inFilter(kind).length))
  const matching = inFilter(filter)
  const rows = (isNewestFirst ? matching.toReversed() : matching).slice(0, limit)
  const { balanceOf, hasFailed: hasNoBalance, totalOf } = useWalletBalances(mint, rows.map(({ trader }) => trader.address), "later")
  const isWaiting = data === null && !hasFailed
  const isEmpty = !isWaiting && rows.length === 0
  return (
    <section className="card trade-card entrants">
      <header>
        <h2>{say("Siapa yang pernah masuk", "Who has entered")}</h2>
        <div className="trade-menus">
          <Menu
            className="trade-menu"
            label={say("Golongan wallet", "Wallet group")}
            options={FILTERS.map((kind) => ({ key: kind, content: <Choice isActive={kind === filter}><span>{filterLabel(kind)} <span className="muted">{countOf(kind)}</span></span></Choice> }))}
            selected={filter}
            onChoose={(kind) => { setFilter(kind); setLimit(ROWS) }}
          >
            <Icon name="filter" /><span>{filterLabel(filter)} <span className="muted">{countOf(filter)}</span></span>
          </Menu>
        </div>
      </header>
      <p className="scan-note muted">
        {data === null ? hasFailed ? null : <Bone>{say("Lengkap sejak trade pertama.", "Complete since the first trade.")}</Bone> : `${coverage(data)} ${say(`Trade di bawah ${usd(HISTORY_MIN_USD)} tidak dihitung.`, `Trades under ${usd(HISTORY_MIN_USD)} aren't counted.`)}`}
      </p>
      <div className={`trade-scroll${isWaiting ? " loading" : ""}`}>
        <table className="entrant-table">
          <thead>
            <tr>
              <th className="wallet-cell">Wallet</th>
              <th className="num" aria-sort={isNewestFirst ? "descending" : "ascending"}>
                <button type="button" className="sort-entry" onClick={() => setIsNewestFirst(!isNewestFirst)}><span className="only-wide">{say("Pertama masuk", "First entry")}</span><span className="only-narrow">{say("Masuk", "Entered")}</span><Icon name={isNewestFirst ? "descending" : "ascending"} /></button>
              </th>
              <th className="num">{say("Beli", "Bought")}</th>
              <th className="num wide">{say("Jual", "Sold")}</th>
              <th className="num wide">{say("Dipegang", "Holding")}</th>
            </tr>
          </thead>
          <tbody>
            {isWaiting
              ? Array.from({ length: 6 }, (_, row) => (
                <tr key={row} aria-hidden="true">{["wallet-cell", "num", "num", "num wide", "num wide"].map((className, i) => <td key={i} className={className}><Bone>$1.24K</Bone></td>)}</tr>
              ))
              : rows.map((entrant) => {
                const holding = <Holding balance={balanceOf(entrant.trader.address)} hasFailed={hasNoBalance} priceUsd={priceUsd} />
                return (
                  <tr key={entrant.trader.address}>
                    <td className="wallet-cell"><WalletButton trader={withWhale(entrant.trader, totalOf(entrant.trader.address))} onOpen={onOpen} /><small className="only-narrow">{say("Dipegang", "Holding")} {holding}</small></td>
                    <td className="num muted"><FirstEntry entrant={entrant} /></td>
                    <td className="num good">{usd(entrant.boughtUsd)}<small className="only-narrow bad">{say("Jual", "Sold")} {usd(entrant.soldUsd)}</small></td>
                    <td className="num wide bad">{usd(entrant.soldUsd)}</td>
                    <td className="num wide">{holding}</td>
                  </tr>
                )
              })}
            {isEmpty
              ? (
                <tr><td className="empty" colSpan={5}>
                  {data === null
                    ? say("Data Jupiter belum bisa dibaca. Dicoba lagi otomatis.", "Couldn't read data from Jupiter. Retrying automatically.")
                    : data.isLoading
                    ? say("Belum ketemu. Riwayatnya masih dibaca.", "None found so far. Still reading the history.")
                    : say("Tidak ada yang ketemu.", "None found.")}
                </td></tr>
              )
              : null}
          </tbody>
        </table>
        {matching.length > limit ? <button type="button" className="button more-entrants" onClick={() => setLimit(limit + ROWS)}>{say("Tampilkan lagi", "Show more")}</button> : null}
      </div>
    </section>
  )
}
