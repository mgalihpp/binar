import { useEffect, useState } from "react"
import { positionFromTrades, sumBySide, type Trade, type Trader, type WalletPosition } from "../../domain/Trade.ts"
import { DOLPHIN_USD, FISH_USD, type WalletBalance, WHALE_USD, type WalletSize, walletSize, withWhale } from "../../domain/WalletSize.ts"
import { compact, price, signed, signedPercent, usd } from "../../report/format.ts"
import { say } from "../../report/language.ts"
import { transactionUrl, walletLinks, xLink } from "../../report/links.ts"
import { sideLabel, traderName } from "../../report/trades.ts"
import { readWalletSummary, readWalletTrades } from "../../wallets/jupiterTrades.ts"
import { LIVE_MS, usePoll } from "./data.ts"
import { findRelays, findTraders, NO_RELAYS } from "./findTraders.ts"
import { Bone, CopyAddress, Elapsed, Facts, Icon, SiteIcon, toneOf } from "./parts.tsx"
import { Sheet } from "./Sheet.tsx"
import { KindBadges, sideTone, type TradedToken, tradeMarketCapText, tradePriceText, WalletFace } from "./trader.tsx"
import { useWalletBalances } from "./walletBalances.ts"

const SUMMARY_MS = 30_000
const SHOWN_TRADES = 30
/** Selama riwayatnya belum selesai dibaca. */
const READING_MS = 200
/** Setelah ini hasil seadanya yang ditampilkan, dan sisanya tetap dicoba di pembaruan biasa. */
const MAX_READING_MS = 15_000
/** Mencari trade lewat perantara bisa lama, jadi setelah ini keterangannya tampil dulu. */
const MAX_WAITING_MS = 3_000

const SIZES: Record<WalletSize, { readonly emoji: string; readonly name: () => string; readonly range: () => string }> = {
  shell: { emoji: "🐚", name: () => say("Kerang", "Shell"), range: () => say(`aset di bawah ${usd(FISH_USD)}`, `under ${usd(FISH_USD)} in assets`) },
  fish: { emoji: "🐟", name: () => say("Ikan", "Fish"), range: () => say(`aset ${usd(FISH_USD)} ke atas`, `${usd(FISH_USD)} or more in assets`) },
  dolphin: { emoji: "🐬", name: () => say("Lumba-lumba", "Dolphin"), range: () => say(`aset ${usd(DOLPHIN_USD)} ke atas`, `${usd(DOLPHIN_USD)} or more in assets`) },
  whale: { emoji: "🐋", name: () => say("Paus", "Whale"), range: () => say(`aset ${usd(WHALE_USD)} ke atas`, `${usd(WHALE_USD)} or more in assets`) }
}

interface BalanceProps {
  /** Null selama belum terbaca. */
  readonly balance: WalletBalance | null
  readonly hasFailed: boolean
}

export const WalletTotal = ({ total }: { total: number | null | undefined }) => {
  if (total === undefined) return <Bone>🐚 $1.24K</Bone>
  if (total === null) return <span className="muted">-</span>
  const { emoji, name, range } = SIZES[walletSize(total)]
  return <span className="wallet-total" title={`${name()}: ${range()}`}><span role="img" aria-label={name()}>{emoji}</span> {usd(total)}</span>
}

/** Sisa di bawah satu sen dianggap habis. */
export const Holding = ({ balance, hasFailed, priceUsd }: BalanceProps & { priceUsd: number }) => {
  if (balance === null) return hasFailed ? <span className="muted">-</span> : <Bone>$1.24K</Bone>
  const value = balance.tokenAmount * priceUsd
  return value < .01 ? <span className="bad">{say("Habis", "None")}</span> : <span>{usd(value)}</span>
}

/** Catatan Jupiter yang nilai belinya lebih kecil dari trade yang kita tahu pasti melewatkan sebagian trade. */
const isMissingTrades = (recorded: WalletPosition | undefined, trades: ReadonlyArray<Trade>): boolean =>
  recorded !== undefined && sumBySide(trades).buy > recorded.boughtUsd * 1.01

interface WalletSheetProps {
  readonly trader: Trader
  readonly token: TradedToken
  readonly avatar?: string | null
  readonly emoji?: string | null
  readonly onClose: () => void
}

/** Rincian satu wallet, supaya tidak perlu pindah ke situs lain. */
export const WalletSheet = ({ avatar = null, emoji = null, onClose, token: { mint, priceUsd, supply, symbol }, trader }: WalletSheetProps) => {
  const { address, twitter } = trader
  const { balanceOf, hasFailed, totalOf } = useWalletBalances(mint, [address])
  const balance = balanceOf(address)
  const total = totalOf(address)
  const { data: summary, hasFailed: hasNoSummary } = usePoll(`${mint}:${address}`, SUMMARY_MS, (signal) => readWalletSummary(mint, address, signal))
  const [openedAt] = useState(Date.now)
  const [isSettled, setIsSettled] = useState(false)
  const [isLate, setIsLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setIsLate(true), MAX_WAITING_MS)
    return () => clearTimeout(timer)
  }, [])
  const { data: history, hasFailed: hasNoTrades } = usePoll(`${mint}:${address}`, isSettled ? LIVE_MS : READING_MS, async (signal) => {
    const relays = await findRelays(mint, address)
    const read = await readWalletTrades(mint, address, relays ?? NO_RELAYS, findTraders, signal)
    const isReading = (relays === null || read.isReading) && Date.now() - openedAt < MAX_READING_MS
    if (!isReading) setIsSettled(true)
    return { ...read, isReading }
  })
  const trades = history?.trades ?? null
  const isReading = history !== null && history.isReading && !history.isTooLong
  const pending = (text: string) => <Bone>{text}</Bone>
  const isWaiting = (trades === null && !hasNoTrades) || (balance === null && !hasFailed) || (summary === null && !hasNoSummary)
    || (isReading && !isLate)
  // Catatan Jupiter melewatkan trade lewat perantara dan sering kosong untuk token yang sudah habis, jadi hitungan sendiri didahulukan.
  // Hasilnya hanya ada bila cocok dengan sisa tokennya, jadi tidak perlu menunggu pemeriksaan pemilik selesai.
  const calculated = history === null || trades === null || !history.isComplete || balance === null ? null : positionFromTrades(trades, balance.tokenAmount, priceUsd)
  const recorded = isMissingTrades(summary?.position, trades ?? []) ? undefined : summary?.position
  // Catatan Jupiter tampil dulu, lalu diganti begitu hitungan sendiri selesai.
  const position = calculated ?? recorded
  const size = total === undefined || total === null ? null : SIZES[walletSize(total)]
  const money = (value: number | undefined) => position === undefined ? pending("$1.24K") : value === undefined ? "-" : usd(value)
  const profit = (value: number | undefined, pct?: number) =>
    position === undefined ? pending("+$1.24K") : value === undefined ? "-" : `${signed(usd(value), value)}${pct === undefined ? "" : ` (${signedPercent(pct)})`}`

  return (
    <Sheet title={traderName(trader)} className="wallet-sheet" onClose={onClose}>
      {() => (
        <div className="sheet-body">
          <div className="wallet-head">
            <WalletFace avatar={avatar} emoji={emoji} />
            <KindBadges trader={withWhale(trader, total)} />
            <CopyAddress address={address} label={say("alamat wallet", "wallet address")} />
            {[...(twitter === null ? [] : [xLink(twitter)]), ...walletLinks(address)].map(({ href, icon, label }) => (
              <a key={label} className="site-link" href={href} target="_blank" rel="noreferrer noopener" aria-label={label} title={label}><SiteIcon name={label} src={icon} /></a>
            ))}
          </div>
          <div className="wallet-size">
            <span className="wallet-emoji" aria-hidden="true">{size?.emoji ?? ""}</span>
            <span className="stack"><b>{size?.name() ?? (total === null ? say("Total aset tidak terbaca", "Total assets unavailable") : <Bone>Lumba-lumba</Bone>)}</b><small>{size?.range() ?? ""}</small></span>
            <span className="stack num"><b>{total === undefined ? <Bone>$11.7K</Bone> : total === null ? "-" : usd(total)}</b><small>{balance === null ? hasFailed ? "-" : <Bone>0.22 SOL</Bone> : say(`termasuk ${compact(balance.sol)} SOL`, `including ${compact(balance.sol)} SOL`)}</small></span>
          </div>
          <h3>{say("Di", "In")} {symbol}</h3>
          <Facts
            items={[
              [say("Masih dipegang", "Still holding"), <Holding balance={balance} hasFailed={hasFailed} priceUsd={priceUsd} />],
              ...(!isWaiting && position === undefined ? [] : [
                [say("Total beli", "Total bought"), <>{money(position?.boughtUsd)}{position ? <span className="muted"> ({compact(position.buys)}x)</span> : null}</>],
                [say("Total jual", "Total sold"), <>{money(position?.soldUsd)}{position ? <span className="muted"> ({compact(position.sells)}x)</span> : null}</>],
                [say("Harga beli rata-rata", "Average buy price"), position === undefined ? pending("$0.00028") : position.averageCostUsd > 0 ? `$${price(position.averageCostUsd)}` : "-"],
                [say("Untung yang sudah diambil", "Realized profit"), profit(position?.realizedUsd), toneOf(position?.realizedUsd ?? 0)],
                [say("Untung yang belum diambil", "Unrealized profit"), profit(position?.unrealizedUsd), toneOf(position?.unrealizedUsd ?? 0)],
                [say("Total untung", "Total profit"), profit(position?.totalUsd, position?.totalPct), toneOf(position?.totalUsd ?? 0)]
              ] satisfies Parameters<typeof Facts>[0]["items"])
            ]}
          />
          {isWaiting || position !== undefined ? null : isReading ? <p className="muted">{say("Sebagian trade wallet ini lewat perantara dan masih dicari. Untung ruginya muncul bila sudah cocok.", "Some of this wallet's trades went through other wallets and are still being looked up. Profit appears once they match.")}</p> : <p className="muted">{say("Untung ruginya tidak bisa dihitung karena riwayat trade wallet ini tidak lengkap.", "Profit can't be calculated because this wallet's trade history is incomplete.")}</p>}
          {isReading && calculated === null && position !== undefined ? <p className="muted">{say("Angka sementara dari Jupiter, masih dicocokkan dengan trade-nya.", "Early numbers from Jupiter, still being checked against the trades.")}</p> : null}
          {position?.isEstimate ? <p className="muted">{say("Untung ruginya perkiraan karena ada sedikit token yang bukan dari trade.", "Profit is an estimate because a few tokens didn't come from trades.")}</p> : null}
          <h3>{say("Trade terakhirnya", "Latest trades")}</h3>
          {trades === null
            ? <p className="muted">{hasNoTrades ? say("Data Jupiter belum bisa dibaca.", "Couldn't read data from Jupiter.") : <Bone>{say("Membaca trade wallet ini", "Reading this wallet's trades")}</Bone>}</p>
            : trades.length === 0
            ? <p className="muted">{say("Belum ada trade.", "No trades yet.")}</p>
            : (
              <ul className="mini-trades">
                {trades.slice(0, SHOWN_TRADES).map((trade) => (
                  <li key={trade.id}>
                    <span className="muted"><Elapsed since={trade.tradedAt} /></span>
                    <span className={sideTone(trade.side)}>{sideLabel(trade.side)}</span>
                    <span className="stack num"><b className={sideTone(trade.side)}>{usd(trade.valueUsd)}</b><small>{compact(trade.amount)} {symbol}</small></span>
                    <span className="stack num"><b>MC {tradeMarketCapText(trade, supply)}</b><small><span className="only-wide">{say("Harga", "Price")} </span>{tradePriceText(trade)}</small></span>
                    <a className="tx-link" href={transactionUrl(trade.signature)} target="_blank" rel="noreferrer noopener" aria-label={say("Lihat transaksi di Solscan", "View transaction on Solscan")}><Icon name="external" /></a>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </Sheet>
  )
}
