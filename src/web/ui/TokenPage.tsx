import { type ReactNode, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { memoLocalized as memo } from "./language.tsx"
import { WIDE } from "./motion.ts"
import type { PoolAssessment, Verdict } from "../../domain/Assessment.ts"
import type { Section } from "../../domain/OnChain.ts"
import type { Risk } from "../../domain/Risk.ts"
import type { TokenReport, TokenSummary } from "../../domain/Report.ts"
import type { Pool, TokenInfo } from "../../domain/Pool.ts"
import type { OnChainIdentity, WalletLabel } from "../../domain/Wallet.ts"
import { age, compact, percent, price, signedPercent, timeframeLabel, usd, withUnit } from "../../report/format.ts"
import { poolLinks, tokenLinks } from "../../report/links.ts"
import {
  binsInRange,
  describeVerification,
  explainVerdict,
  groupLabel,
  kindLabel,
  netResult,
  reasons,
  resultLabel,
  stepName,
  tokenVerdict,
  totalFeePct,
  verdictLabel,
  VERDICTS
} from "../../report/summary.ts"
import { LiquidityChart, LiquiditySkeleton, Sparkline } from "./charts.tsx"
import { PoolChart, PoolChartSkeleton } from "./PoolChart.tsx"
import type { Remote, TokenTab } from "./data.ts"
import { PullToRefresh } from "./PullToRefresh.tsx"
import { Bone, Card, CopyAddress, Facts, Icon, Live, Notice, SiteIcon, TokenBadges, TokenIcon, toneOf } from "./parts.tsx"
import { words } from "../../domain/Words.ts"
import { say, tell } from "../../report/language.ts"
import { PoolPicker } from "./PoolPicker.tsx"
import { TradesTab } from "./TradesTab.tsx"
import { WalletFace } from "./trader.tsx"
import { WalletSheet } from "./WalletSheet.tsx"
import { WatchButton } from "./WatchButton.tsx"
import { TokenAlertButton } from "./AlertsSheet.tsx"
import { type Trader, tradePrice } from "../../domain/Trade.ts"
import { WHALE_USD } from "../../domain/WalletSize.ts"
import type { TradedToken } from "./trader.tsx"
import type { TradeAlert } from "../../domain/TradeAlert.ts"

const WhenOk = <A,>({ children, section }: { section: Section<A>; children: (data: A) => ReactNode }) =>
  section.status === "ok" ? <>{children(section.data)}</> : <p className="unavailable">{say("Data tidak tersedia.", "Data unavailable.")} {tell(section.reason)}</p>

/** Menu di bawah tombolnya pada layar sempit, deretan ikon pada layar lebar. Popover membuat ketukan di luar dan Escape menutupnya. */
const Links = ({ mint, pool }: { mint: string; pool: Pool | null }) => {
  const id = useId()
  return (
    <>
      <button type="button" className="links-button" popoverTarget={id} aria-label={say("Buka di situs lain", "Open on another site")}><Icon name="external" /><Icon name="down" /></button>
      <nav id={id} popover="auto" className="links" aria-label={say("Tautan luar", "External links")} onClick={({ currentTarget }) => currentTarget.hidePopover()}>
        {[...(pool === null ? [] : poolLinks(pool)), ...tokenLinks(mint)].map(({ href, icon, label }) => (
          <a key={label} href={href} target="_blank" rel="noreferrer noopener" aria-label={label} title={label}><SiteIcon name={label} src={icon} /><span className="links-name">{label}</span></a>
        ))}
      </nav>
    </>
  )
}

const LinksSkeleton = () => (
  <>
    <i className="links-button bone" aria-hidden="true" />
    <div className="links" aria-hidden="true">
      {[...poolLinks({ address: "" as Pool["address"], kind: "dlmm" }), ...tokenLinks("")].map(({ label }) => <span key={label} className="bone" />)}
    </div>
  </>
)

type OpenWallet = (trader: Trader) => void

interface WalletOwnerProps {
  readonly address: string
  readonly label: WalletLabel | null
  readonly identity?: OnChainIdentity
  readonly isWhale?: boolean
  readonly onOpen: OpenWallet
  /** Keterangan di bawah nama. */
  readonly children: ReactNode
}

/** Pemilik wallet di daftar holder dan LP. Kliknya membuka rincian dan trade wallet itu. */
const WalletOwner = ({ address, children, identity, isWhale = false, label, onOpen }: WalletOwnerProps) => {
  const twitter = (label === null ? identity?.twitter : label.twitter) ?? null
  const name = label === null ? identity?.domain ?? null : label.name
  const trader: Trader = { address, name, twitter, kinds: [...(label === null ? [] : [label.kind]), ...(isWhale ? ["whale" as const] : [])], avatar: label?.avatar ?? null, emoji: label?.emoji ?? null }
  const shown = name ?? (twitter === null ? say("Tanpa nama", "Unnamed") : `@${twitter}`)
  return (
    <button type="button" className="wallet-owner" title={say("Lihat trade wallet ini", "View this wallet's trades")} onClick={() => onOpen(trader)}>
      {label === null ? null : <WalletFace avatar={label.avatar ?? null} emoji={label.emoji ?? null} />}
      <span className="stack"><b>{shown}</b>{children}</span>
    </button>
  )
}

/** Bagian laporan yang bisa tiba lebih belakang dari ringkasan. "loading" selama masih dibaca. */
export type ReportSection<K extends "bins" | "lps" | "holders" | "labels"> = TokenReport[K] | "loading"

export interface TokenSections {
  readonly bins: ReportSection<"bins">
  readonly lps: ReportSection<"lps">
  readonly holders: ReportSection<"holders">
  readonly labels: ReportSection<"labels">
}

const TileBones = () => <><b><Bone>24</Bone></b><small><Bone>{say("membaca Solana", "reading Solana")}</Bone></small></>

const Insiders = memo(({ holders, labels, lps }: Pick<TokenSections, "holders" | "labels" | "lps">) => {
  const kols = labels === "loading" ? null : labels.status === "ok" ? labels.data.holdings.filter(({ label }) => label.kind === "kol") : undefined
  const tiles: ReadonlyArray<readonly [string, string | null, string]> = [
    [say("KOL memegang", "KOLs holding"), kols === null ? null : kols === undefined ? "n/a" : String(kols.length), kols === null ? "" : kols === undefined ? say("tidak tersedia", "unavailable") : `${percent(kols.reduce((sum, { supplyPct }) => sum + supplyPct, 0))} ${say("suplai", "of supply")}`],
    lps === "loading" ? ["Smart LP", null, ""] : ["Smart LP", lps.status === "ok" ? String(lps.data.smartCount) : "n/a", lps.status === "ok" ? say(`dari ${lps.data.checkedCount} LP terbesar`, `of ${lps.data.checkedCount} largest LPs`) : say("tidak tersedia", "unavailable")],
    holders === "loading"
      ? [say("Holder besar", "Large holders"), null, ""]
      : [say("Holder besar", "Large holders"), holders.status === "ok" ? String(holders.data.whaleCount) : "n/a", holders.status === "ok" ? say("pegang 1% suplai atau $100K", "hold 1% of supply or $100K") : say("tidak tersedia", "unavailable")],
    holders === "loading"
      ? [say("10 holder terbesar", "Top 10 holders"), null, ""]
      : [say("10 holder terbesar", "Top 10 holders"), holders.status === "ok" ? percent(holders.data.top10Pct) : "n/a", holders.status === "ok" ? say("dari suplai", "of supply") : say("tidak tersedia", "unavailable")]
  ]
  return (
    <ul className="tiles">
      {tiles.map(([label, value, note]) => <li key={label}><span>{label}</span>{value === null ? <TileBones /> : <><b><Live>{value}</Live></b><small>{note}</small></>}</li>)}
    </ul>
  )
})

const InsidersSkeleton = () => (
  <ul className="tiles" aria-hidden="true">
    {[say("KOL memegang", "KOLs holding"), "Smart LP", say("Holder besar", "Large holders"), say("10 holder terbesar", "Top 10 holders")].map((label) => (
      <li key={label}><span>{label}</span><TileBones /></li>
    ))}
  </ul>
)

const WalletsSkeleton = ({ title }: { title: string }) => (
  <Card title={title}>
    <ul className="wallets" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i}>
          <span className="stack"><b><Bone>@namawallet</Bone></b><small><Bone>{say("KOL, menurut Jupiter", "KOL, per Jupiter")}</Bone></small></span>
          <span className="stack num"><b><Bone>1.32%</Bone></b><small><Bone>$2.49K</Bone></small></span>
          <span className="copy bone">AoGe...cMFe 00</span>
        </li>
      ))}
    </ul>
  </Card>
)

const ReasonsSkeleton = () => (
  <Card title={say("Alasan", "Reasons")}>
    <ul className="reasons" aria-hidden="true">
      {["Hasil bersih LP 24 jam 8.58%", "Fee / TVL 6.67%", "Trader unik 5.48K", "TVL aktif $23K"].map((reason) => <li key={reason}><Bone>{reason}</Bone></li>)}
    </ul>
  </Card>
)

const Reasons = ({ assessment }: { assessment: PoolAssessment }) => {
  const { strengths, weaknesses } = reasons(assessment.criteria)
  const tone = { block: "bad", hold: "warn", warn: "warn" } as const
  return (
    <ul className="reasons">
      {assessment.risks.map(({ message, severity }) => <li key={message.id} className={tone[severity]}>{tell(message)}</li>)}
      {strengths.map((reason) => <li key={reason} className="good">{reason}</li>)}
      {weaknesses.map((reason) => <li key={reason} className="muted-dot">{reason}</li>)}
    </ul>
  )
}

interface PoolOverviewProps {
  readonly assessment: PoolAssessment
  readonly now: number
  readonly bins: ReportSection<"bins">
}

const PoolOverview = memo(({ assessment, bins: liquidity, now }: PoolOverviewProps) => {
  const { estimate, pool } = assessment
  const { day } = pool
  const bins = binsInRange(assessment)
  const verification = describeVerification(assessment.verification)
  return (
    <>
      <PoolChart pool={pool} now={now} />
      <Card title={say("Alasan", "Reasons")}><Reasons assessment={assessment} /></Card>
      <Card title={pool.kind === "dlmm" ? say("Likuiditas per bin", "Liquidity per bin") : say("Likuiditas per tick", "Liquidity per tick")}>
        {liquidity === "loading" ? <LiquiditySkeleton /> : <WhenOk section={liquidity}>{(data) => <LiquidityChart liquidity={data} pool={pool} />}</WhenOk>}
      </Card>
      <Card title={resultLabel(assessment, now)}>
        <p className={`headline ${toneOf(estimate?.netPct ?? 0)}`}>{netResult(assessment)}</p>
        {estimate === null ? null : (
          <Facts
            items={[
              [say("Dari fee", "From fees"), signedPercent(estimate.feePct), toneOf(estimate.feePct)],
              [say("Dari perubahan nilai posisi", "From change in position value"), signedPercent(estimate.valueChangePct), toneOf(estimate.valueChangePct)],
              [say("Dibanding hold", "Versus holding"), signedPercent(estimate.divergencePct), toneOf(estimate.divergencePct)],
              [say("Rentang harga", "Price range"), `${price(estimate.rangeLow)} ${say("sampai", "to")} ${price(estimate.rangeHigh)}`],
              ...(bins === null ? [] : [[say("Bin untuk menutupnya", "Bins to cover it"), String(bins)] as const])
            ]}
          />
        )}
      </Card>
      <Card title={say("Fee per periode", "Fees by period")}>
        <div className="table-wrap">
          <table>
            <thead><tr><th>{say("Periode", "Period")}</th><th className="num">Fee/TVL</th><th className="num">{say("Per jam", "Per hour")}</th><th className="num">Fee</th><th className="num">Volume</th></tr></thead>
            <tbody>
              {pool.pace.map(({ fee, feeTvlPct, hours, timeframe, volume }) => (
                <tr key={timeframe}><td>{timeframeLabel(timeframe)}</td><td className="num">{percent(feeTvlPct)}</td><td className="num">{percent(feeTvlPct / hours)}</td><td className="num">{usd(fee)}</td><td className="num">{usd(volume)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Pool">
        <Facts
          items={[
            [say("Alamat pool", "Pool address"), <CopyAddress address={pool.address} label={say("alamat pool", "pool address")} />],
            [say("Harga", "Price"), `${price(pool.price)} ${pool.quote.symbol}`],
            [say("Fee swap sekarang", "Current swap fee"), totalFeePct(assessment)],
            [say("Jenis pool", "Pool type"), kindLabel(pool)],
            [stepName(pool), String(pool.step)],
            [say("Umur pool", "Pool age"), age(pool.createdAt, now)],
            ["TVL", usd(pool.tvl)],
            [say("TVL aktif", "Active TVL"), usd(pool.activeTvl)],
            [say("Volume 24 jam", "Volume 24h"), usd(day.volume)],
            [say("Trader unik", "Unique traders"), compact(day.uniqueTraders)],
            [say("Swap", "Swaps"), compact(day.swapCount)],
            [say("Setoran 24 jam", "Deposits 24h"), usd(day.deposits)],
            [say("Penarikan 24 jam", "Withdrawals 24h"), usd(day.withdrawals)],
            [say("Aliran bersih", "Net flow"), usd(day.netDeposits), toneOf(day.netDeposits)],
            [say("Posisi dalam rentang", "Positions in range"), `${compact(pool.activePositions)} ${say("dari", "of")} ${compact(pool.openPositions)}`],
            [say("Posisi baru 24 jam", "New positions 24h"), compact(day.positionsCreated)],
            [say("Volatilitas", "Volatility"), day.volatility.toFixed(2)],
            [say("Likuiditas terkunci", "Locked liquidity"), percent(pool.permanentLockPct + pool.vestingLockPct)]
          ]}
        />
        <p className={`verification ${verification.tone}`}>{verification.text}</p>
      </Card>
      <Card title={`${say("Rincian skor", "Score breakdown")}: ${assessment.score.toFixed(0)}`}>
        <ul className="criteria">
          {assessment.criteria.map(({ group, id, label, score, unit, value, weight }) => (
            <li key={id}>
              <span className="stack">{tell(label)}<small>{groupLabel(group)}, {say("bobot", "weight")} {weight}</small></span>
              <span className="num">{withUnit(value, unit)}</span>
              <span className="meter" role="img" aria-label={`${say("Skor", "Score")} ${(score * 100).toFixed(0)}/100`}><i style={{ width: `${score * 100}%` }} /></span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
})

const Safety = ({ report: { facts, mintRisks, token } }: { report: TokenSummary }) => {
  const authority = (value: string | null, empty: string) =>
    value === null ? <span className="good">{empty}</span> : <CopyAddress address={value} label={say("alamat pemegang kewenangan", "authority address")} />
  return (
    <Card title={say("Keamanan kontrak", "Contract safety")}>
      <Facts
        items={[
          ["Mint authority", authority(facts.mintAuthority, say("Sudah dilepas", "Revoked"))],
          ["Freeze authority", authority(facts.freezeAuthority, say("Sudah dilepas", "Revoked"))],
          ["Permanent delegate", authority(facts.permanentDelegate, say("Tidak ada", "None"))],
          ["Transfer hook", authority(facts.transferHookProgram, say("Tidak ada", "None"))],
          [say("Pajak transfer", "Transfer tax"), percent(facts.transferFeeBps / 100), facts.transferFeeBps > 0 ? "bad" : "good"],
          ["Program", facts.program === "spl-token" ? "SPL Token" : "Token-2022"]
        ]}
      />
      <ul className="reasons">
        {mintRisks.map(({ message, severity }) => <li key={message.id} className={severity === "block" ? "bad" : "warn"}>{tell(message)}</li>)}
        {token?.warnings.map(({ message }) => <li key={message} className="warn">{say("Catatan Meteora", "Meteora note")}: {message}</li>)}
      </ul>
    </Card>
  )
}

const Labels = ({ labels, onOpen }: { labels: TokenReport["labels"]; onOpen: OpenWallet }) => (
  <Card title={say("KOL dan top trader", "KOLs and top traders")}>
    <WhenOk section={labels}>
      {({ checkedCount, holdings }) => holdings.length === 0
        ? <p>{say(`Dari ${checkedCount} wallet berlabel yang dicek, tidak ada yang masih memegang token ini.`, `None of the ${checkedCount} labelled wallets checked still hold this token.`)}</p>
        : (
          <ul className="wallets">
            {holdings.map(({ label, supplyPct, valueUsd }) => (
              <li key={label.address}>
                <WalletOwner address={label.address} label={label} onOpen={onOpen}><small>{label.kind === "kol" ? "KOL" : "Top trader"}, {say("menurut", "per")} {label.source}</small></WalletOwner>
                <span className="stack num"><b>{percent(supplyPct)}</b><small>{usd(valueUsd)}</small></span>
                <CopyAddress address={label.address} label={say("alamat wallet", "wallet address")} />
              </li>
            ))}
          </ul>
        )}
    </WhenOk>
  </Card>
)

const HolderTab = memo(({ holders, labels, onOpen }: { holders: ReportSection<"holders">; labels: ReportSection<"labels">; onOpen: OpenWallet }) => (
  <>
    {labels === "loading" ? <WalletsSkeleton title={say("KOL dan top trader", "KOLs and top traders")} /> : <Labels labels={labels} onOpen={onOpen} />}
    {holders === "loading" ? <WalletsSkeleton title={say("Holder terbesar", "Largest holders")} /> : (
      <Card title={say("Holder terbesar", "Largest holders")}>
        <WhenOk section={holders}>
          {(data) => (
            <>
              <Facts
                items={[
                  [say("Holder dengan saldo", "Holders with a balance"), data.holderCount === null ? say("tidak dihitung", "not counted") : compact(data.holderCount)],
                  [say("10 wallet terbesar", "Top 10 wallets"), percent(data.top10Pct)],
                  [say("Dipegang pool dan program", "Held by pools and programs"), percent(data.programPct)],
                  [say("Holder besar", "Large holders"), String(data.whaleCount)]
                ]}
              />
              <ul className="wallets">
                {data.wallets.map(({ address, identity, isWhale, label, supplyPct, valueUsd }) => (
                  <li key={address}>
                    <WalletOwner address={address} label={label} identity={identity} isWhale={label?.kind !== "exchange" && valueUsd >= WHALE_USD} onOpen={onOpen}><small>{isWhale ? say("Holder besar", "Large holder") : "Holder"}</small></WalletOwner>
                    <span className="stack num"><b>{percent(supplyPct)}</b><small>{usd(valueUsd)}</small></span>
                    <CopyAddress address={address} label={say("alamat wallet", "wallet address")} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </WhenOk>
      </Card>
    )}
  </>
))

const LpTab = memo(({ name, onOpen, section }: { name: string; section: TokenReport["lps"]; onOpen: OpenWallet }) => (
  <Card title={`${say("LP di", "LPs in")} ${name}`}>
    <WhenOk section={section}>
      {(lps) => (
        <>
          <Facts items={[["LP", compact(lps.ownerCount)], [say("Posisi", "Positions"), compact(lps.positionCount)], ["Smart LP", say(`${lps.smartCount} dari ${lps.checkedCount} dicek`, `${lps.smartCount} of ${lps.checkedCount} checked`)]]} />
          <ul className="wallets">
            {lps.wallets.map(({ address, identity, isSmart, label, record }) => (
              <li key={address}>
                <WalletOwner address={address} label={label} identity={identity} onOpen={onOpen}>
                  <small className={isSmart ? "good" : ""}>{isSmart ? "Smart LP" : "LP"}, {compact(record.closedPositions)} {say("posisi ditutup", "positions closed")}</small>
                </WalletOwner>
                <span className="stack num"><b className={toneOf(record.pnlSol)}>{record.pnlSol > 0 ? "+" : ""}{compact(record.pnlSol)} SOL</b><small>{usd(record.pnlUsd)}</small></span>
                <CopyAddress address={address} label={say("alamat wallet", "wallet address")} />
              </li>
            ))}
          </ul>
        </>
      )}
    </WhenOk>
  </Card>
))

interface TokenHeadProps {
  readonly isLoading: boolean
  readonly mint: string | null
  readonly pool: Pool | null
  readonly token: TokenInfo | null
  readonly onBack: () => void
}

const NAME_MIN = 72

/** Deretan ikon tautan muat di header drawer, atau nama dan tombol tutup yang terdorong. */
const linksFit = (head: HTMLElement): boolean => {
  const stack = head.querySelector<HTMLElement>(".stack")
  const close = head.querySelector<HTMLElement>(".back")
  if (stack === null || close === null) return true
  const box = head.getBoundingClientRect()
  return stack.getBoundingClientRect().width >= NAME_MIN
    && head.scrollWidth <= head.clientWidth + 1
    && close.getBoundingClientRect().right <= box.right + 1
}

/** Tetap menempel di atas saat digulir. Di drawer, tautan jadi tombol bila deretan ikonnya tidak muat. */
const TokenHead = ({ isLoading, mint, onBack, pool, token }: TokenHeadProps) => {
  const head = useRef<HTMLDivElement>(null)
  const [linksMenu, setLinksMenu] = useState(false)

  useLayoutEffect(() => {
    const element = head.current
    if (element === null) return
    const sync = () => {
      if (!matchMedia(WIDE).matches) {
        element.removeAttribute("data-links")
        setLinksMenu(false)
        return
      }
      const wasMenu = element.dataset.links === "menu"
      // Diukur dalam mode ikon, supaya menu yang sudah ringkas tidak dianggap muat lalu melebar lagi.
      element.dataset.links = "row"
      const fits = linksFit(element)
      element.dataset.links = fits ? "row" : "menu"
      setLinksMenu(!fits)
      // Menu yang baru saja dibuka tidak ditutup ulang oleh pengukuran berikutnya.
      if (!fits && !wasMenu) element.querySelector<HTMLElement>(".links")?.hidePopover?.()
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(element)
    const wide = matchMedia(WIDE)
    wide.addEventListener("change", sync)
    return () => {
      observer.disconnect()
      wide.removeEventListener("change", sync)
    }
  }, [isLoading, mint, pool?.address])

  return (
    <div ref={head} className="token-head" data-links={linksMenu ? "menu" : "row"}>
      <button type="button" className="round back" aria-label={say("Tutup laporan", "Close report")} onClick={onBack}><Icon name="back" /><Icon name="close" /></button>
      {token === null ? <i className={`token-icon${isLoading ? " bone" : ""}`} /> : <TokenIcon token={token} />}
      <span className="stack">
        <h1>{token?.symbol ?? (isLoading ? <Bone>TOKEN</Bone> : "Token")}</h1>
        <span className="sub">{token?.name ?? (isLoading ? <Bone>{say("Nama token", "Token name")}</Bone> : say("Tidak ada di Meteora", "Not on Meteora"))}</span>
      </span>
      <div className="header-actions">
        {pool === null ? <span className="header-placeholder" /> : <WatchButton pool={pool} />}
        {mint === null ? <span className="header-placeholder" /> : <TokenAlertButton compact token={{ mint, symbol: token?.symbol ?? "Token", icon: token?.icon ?? "" }} />}
      </div>
      {mint !== null ? <Links mint={mint} pool={pool} /> : isLoading ? <LinksSkeleton /> : null}
      {mint !== null ? <CopyAddress address={mint} label={say("alamat token", "token address")} /> : isLoading ? <span className="copy bone">AoGe...cMFe 00</span> : null}
    </div>
  )
}

const PriceLine = ({ now, token, trend }: { now: number; token: TokenInfo | null; trend: ReadonlyArray<number> }) => (
  <div className="price-line">
    <b className="metric">{token === null ? <Bone>$0.00538</Bone> : <Live>{`$${price(token.priceUsd)}`}</Live>}</b>
    {token === null ? <i className="sparkline bone" /> : <Sparkline points={trend} width={120} height={48} />}
    <span className="sub">
      {token === null
        ? ["00 MC $5.36M", "00 9.71K", say("00 3 bulan", "00 3 months")].map((text) => <span key={text} className="stat-badge bone" aria-hidden="true">{text}</span>)
        : <TokenBadges token={token} now={now} />}
    </span>
  </div>
)

const VerdictBanner = ({ risks, verdict }: { risks: ReadonlyArray<Risk>; verdict: Verdict | null }) => (
  <div className={`verdict-banner ${verdict === null ? "warn" : VERDICTS[verdict].tone}`}>
    <b>{verdict === null ? say("Belum ada pool", "No pool yet") : verdictLabel(verdict)}</b>
    <p>{verdict === null ? say("Token ini belum punya pool Meteora DLMM.", "This token has no Meteora DLMM pool yet.") : <Live>{explainVerdict(verdict, risks)}</Live>}</p>
  </div>
)

const VerdictSkeleton = () => (
  <div className="verdict-banner muted" aria-hidden="true"><b><Bone>{say("Pantau dulu", "Watch first")}</Bone></b><p><Bone>{say("Harga turun 45% dari puncak 24 jam.", "Price is down 45% from its 24h high.")}</Bone></p></div>
)

const TABS = { overview: words("Ringkasan", "Overview"), trades: words("Trade", "Trades"), holders: words("Holder", "Holders"), lps: words("LP", "LPs") } as const satisfies Record<TokenTab, unknown>

interface TokenPageProps {
  readonly remote: Remote<TokenSummary>
  readonly sections: TokenSections
  /** Alamat pool yang dipilih, atau alamat token bila belum memilih. */
  readonly chosen: string
  readonly onChoose: (pool: string) => void
  /** Hasil screening token dari pool yang diklik. Tampil selagi holder dan LP dibaca. */
  readonly known: ReadonlyArray<PoolAssessment>
  readonly tab: TokenTab
  readonly onTab: (tab: TokenTab) => void
  /** Alert yang membuka laporan ini. */
  readonly alert: TradeAlert | undefined
  readonly onBack: () => void
}

/** Alert sudah cukup untuk menampilkan trade dan wallet-nya selagi laporan token dibaca. */
const tokenOf = ({ icon, mint, symbol, trade }: TradeAlert): TradedToken =>
  ({ mint, symbol, icon, priceUsd: tradePrice(trade) ?? 0, supply: null })

const labelOf = (sections: TokenSections, address: string): WalletLabel | null => {
  if (sections.labels !== "loading" && sections.labels.status === "ok") {
    const found = sections.labels.data.holdings.find(({ label }) => label.address === address)
    if (found !== undefined) return found.label
  }
  if (sections.holders !== "loading" && sections.holders.status === "ok") {
    return sections.holders.data.wallets.find((wallet) => wallet.address === address)?.label ?? null
  }
  return null
}

export const TokenPage = memo(({ alert, chosen, known, onBack, onChoose, onTab, remote, sections, tab }: TokenPageProps) => {
  const { error, isLoading, reload } = remote
  // Saat pindah pool, data token yang sama tetap tampil; hanya bagian milik pool yang dimuat ulang.
  const latest = useRef(remote.data)
  if (remote.data !== null) latest.current = remote.data
  const report = remote.data ?? latest.current
  const [wallet, setWallet] = useState<Trader | null>(null)
  const tabList = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  // Alert berikutnya untuk token yang sama datang ke laporan yang sudah terbuka.
  useLayoutEffect(() => {
    // Alert contoh tidak punya wallet sungguhan.
    if (alert !== undefined && alert.trade.trader.address !== "") setWallet(alert.trade.trader)
  }, [alert])

  // Isi tab baru mulai dari atas. Deretan tab tetap di tempatnya, jadi kepala laporan tidak melompat masuk.
  useLayoutEffect(() => {
    const [bar, content] = [tabList.current, panel.current]
    if (bar === null || content === null) return
    const gap = parseFloat(getComputedStyle(bar).marginBottom)
    // Yang bergulir adalah panel laporan di layar lebar dan halaman di layar sempit; yang lain diam saja.
    for (const scroller of [bar.closest(".detail-pane"), window]) {
      scroller?.scrollBy(0, Math.min(0, content.getBoundingClientRect().top - bar.getBoundingClientRect().bottom - gap))
    }
  }, [tab])

  const pools = report?.pools ?? known
  const assessment = pools.find(({ pool }) => pool.address === chosen) ?? report?.focus ?? pools[0]
  const bins: ReportSection<"bins"> = report !== null && report.focus?.pool.address === assessment?.pool.address
    ? sections.bins
    : error === null ? "loading" : { status: "unavailable", reason: error }
  const lps: ReportSection<"lps"> = report !== null && report.focus?.pool.address === assessment?.pool.address
    ? sections.lps
    : error === null ? "loading" : { status: "unavailable", reason: error }
  const token = report === null ? known[0]?.pool.base ?? null : report.token
  const mint = report?.mint ?? token?.address ?? null
  // Objek baru tiap render akan menggagalkan memo di tab trade, jadi hitungannya dihafal dari tokennya.
  const traded = useMemo<TradedToken | null>(() => mint !== null && token !== null
    ? { mint, symbol: token.symbol, icon: token.icon, priceUsd: token.priceUsd, supply: token.priceUsd > 0 && token.marketCap > 0 ? token.marketCap / token.priceUsd : null }
    : alert !== undefined ? tokenOf(alert) : mint !== null ? { mint, symbol: "Token", icon: "", priceUsd: 0, supply: null } : null,
  [mint, token, alert])
  const risks = useMemo(() => [...(report?.mintRisks ?? []), ...(assessment?.risks ?? [])], [report?.mintRisks, assessment?.risks])
  const now = report?.generatedAt ?? Date.now()

  if (report === null && error !== null) {
    return (
      <div className="token-page">
        <TokenHead isLoading={false} mint={mint} pool={assessment?.pool ?? null} token={token} onBack={onBack} />
        <Notice onRetry={reload}>{tell(error)}</Notice>
      </div>
    )
  }
  return (
    <div className="token-page" aria-busy={report === null}>
      <PullToRefresh isLoading={isLoading} onRefresh={reload} />
      <TokenHead isLoading={report === null} mint={mint} pool={assessment?.pool ?? null} token={token} onBack={onBack} />
      {token === null && report !== null ? null : <PriceLine token={token} trend={assessment?.pool.day.priceTrend ?? []} now={now} />}
      {error === null ? null : <Notice isFloating onRetry={reload}>{tell(error)} {say("Yang tampil masih data terakhir.", "You're seeing the last loaded data.")}</Notice>}
      {report === null && assessment === undefined
        ? <VerdictSkeleton />
        : (
          <VerdictBanner
            key={assessment?.pool.address}
            verdict={tokenVerdict({ focus: assessment ?? null, mintRisks: report?.mintRisks ?? [] })}
            risks={risks}
          />
        )}
      {report === null ? <InsidersSkeleton /> : <Insiders holders={sections.holders} labels={sections.labels} lps={lps} />}

      <div ref={tabList} className="tabs" role="tablist">
        {(Object.keys(TABS) as ReadonlyArray<TokenTab>).map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => onTab(key)}>{tell(TABS[key])}</button>
        ))}
      </div>
      <div ref={panel} role="tabpanel" className="cards">
        {tab === "trades" && traded !== null ? <TradesTab key={traded.mint} token={traded} onOpen={setWallet} /> : null}
        {tab === "holders" ? report === null ? <WalletsSkeleton title={say("KOL dan top trader", "KOLs and top traders")} /> : <HolderTab holders={sections.holders} labels={sections.labels} onOpen={setWallet} /> : null}
        {tab === "lps" ? lps === "loading" ? <WalletsSkeleton title={`${say("LP di", "LPs in")} ${assessment?.pool.name ?? "pool"}`} /> : <LpTab name={assessment?.pool.name ?? "pool"} section={lps} onOpen={setWallet} /> : null}
        {tab === "overview" ? (
          <>
            {pools.length === 0 && report !== null ? null : (
              <PoolPicker pools={pools} selected={assessment} onChoose={onChoose} />
            )}
            {assessment !== undefined
              ? <PoolOverview key={assessment.pool.address} assessment={assessment} now={now} bins={bins} />
              : report === null ? <><PoolChartSkeleton /><ReasonsSkeleton /></> : null}
            {report === null ? null : <Safety report={report} />}
          </>
        ) : null}
      </div>
      {wallet === null || traded === null ? null : (
        <WalletSheet
          key={wallet.address}
          trader={wallet}
          token={traded}
          avatar={wallet.avatar ?? labelOf(sections, wallet.address)?.avatar ?? null}
          emoji={wallet.emoji ?? labelOf(sections, wallet.address)?.emoji ?? null}
          onClose={() => setWallet(null)}
        />
      )}
    </div>
  )
})
