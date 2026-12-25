import { type ReactNode, useMemo, useState } from "react"
import type { PoolAssessment, Verdict } from "../../domain/Assessment.ts"
import type { ScreenResult } from "../../domain/Report.ts"
import { age, compact, percent, usd } from "../../report/format.ts"
import { netResult, verdictLabel, VERDICTS } from "../../report/summary.ts"
import { Sparkline } from "./charts.tsx"
import { type Remote, useSavedChoice } from "./data.ts"
import { applyFilters, countFilters, FilterSheet, loadFilters, NO_FILTERS, saveFilters } from "./filters.tsx"
import { PullToRefresh } from "./PullToRefresh.tsx"
import { Bone, Icon, Notice, PageHead, PoolIcons, toneOf, VerdictBadge } from "./parts.tsx"
import { words } from "../../domain/Words.ts"
import { say, tell } from "../../report/language.ts"
import { Menu } from "./Menu.tsx"
import { useGlide } from "./motion.ts"

const hourFee = ({ pool }: PoolAssessment): number =>
  pool.pace.find(({ timeframe }) => timeframe === "1h")?.feeTvlPct ?? 0

const SORTS = {
  score: { label: words("Skor", "Score"), read: ({ score }: PoolAssessment) => score },
  feeDay: { label: words("Fee/TVL 24j", "Fee/TVL 24h"), read: ({ pool }: PoolAssessment) => pool.day.feeTvlPct },
  feeHour: { label: words("Fee/TVL 1j", "Fee/TVL 1h"), read: hourFee },
  net: { label: words("Hasil LP", "LP return"), read: ({ estimate }: PoolAssessment) => estimate?.netPct ?? Number.NEGATIVE_INFINITY },
  volume: { label: words("Volume", "Volume"), read: ({ pool }: PoolAssessment) => pool.day.volume },
  tvl: { label: words("TVL", "TVL"), read: ({ pool }: PoolAssessment) => pool.tvl },
  marketCap: { label: words("Market cap", "Market cap"), read: ({ pool }: PoolAssessment) => pool.base.marketCap },
  newest: { label: words("Terbaru", "Newest"), read: ({ pool }: PoolAssessment) => pool.createdAt }
} as const
type SortKey = keyof typeof SORTS
const SORT_KEYS = Object.keys(SORTS) as ReadonlyArray<SortKey>

type VerdictTab = "semua" | Verdict
const VERDICT_TABS: ReadonlyArray<VerdictTab> = ["semua", "layak", "pantau", "lewati", "hindari"]
const PAGE_SIZE = 40
const tabLabel = (tab: VerdictTab): string => (tab === "semua" ? say("Semua", "All") : verdictLabel(tab))
const tabTone = (tab: VerdictTab): string => (tab === "semua" ? "all" : VERDICTS[tab].tone)

/** Satu baris pilihan di menu: centang menandai yang aktif. */
const Choice = ({ children, isActive }: { children: ReactNode; isActive: boolean }) => (
  <>{children}{isActive ? <Icon name="check" /> : <span />}</>
)

interface PoolRowProps {
  readonly assessment: PoolAssessment
  readonly isSelected: boolean
  readonly now: number
  readonly onSelect: () => void
}

const PoolRow = ({ assessment, isSelected, now, onSelect }: PoolRowProps) => {
  const { estimate, pool, score } = assessment
  return (
    <li>
      <button type="button" className="pool-row" aria-current={isSelected} onClick={onSelect}>
        <span className="who">
          <PoolIcons pool={pool} />
          <span className="stack">
            <b className="name">{pool.name}</b>
            <span className="sub">Bin {pool.binStep}, fee {percent(pool.baseFeePct)}, {age(pool.createdAt, now)}</span>
          </span>
        </span>
        <span className="verdict"><VerdictBadge verdict={assessment.verdict} /></span>
        <span className="stack num score"><b>{score.toFixed(0)}</b><span className="sub only-narrow">{say("skor", "score")}</span></span>
        <span className="stack num fee"><b>{percent(pool.day.feeTvlPct)}</b><span className="sub only-narrow">fee/TVL</span></span>
        <span className="num hour">{percent(hourFee(assessment))}</span>
        <span className={`stack num net ${toneOf(estimate?.netPct ?? 0)}`}><b>{netResult(assessment)}</b><span className="sub only-narrow">{say("hasil LP", "LP return")}</span></span>
        <span className="num tvl">{usd(pool.tvl)}</span>
        <span className="num volume">{usd(pool.day.volume)}</span>
        <span className="num traders">{compact(pool.day.uniqueTraders)}</span>
        <span className="trend"><Sparkline points={pool.day.priceTrend} width={84} height={28} /></span>
      </button>
    </li>
  )
}

const PoolRowSkeleton = () => (
  <li className="pool-row" aria-hidden="true">
    <span className="who">
      <span className="pool-icons"><i className="token-icon bone" /><i className="token-icon bone" /></span>
      <span className="stack"><b className="name"><Bone>TOKEN/SOL</Bone></b><span className="sub"><Bone>{say("Bin 100, fee 2.00%, 3 hari", "Bin 100, fee 2.00%, 3 days")}</Bone></span></span>
    </span>
    <span className="verdict"><span className="badge bone">{say("Layak pool", "Good to pool")}</span></span>
    <span className="stack num score"><b><Bone>87</Bone></b><span className="sub only-narrow">{say("skor", "score")}</span></span>
    <span className="stack num fee"><b><Bone>6.69%</Bone></b><span className="sub only-narrow">fee/TVL</span></span>
    <span className="num hour"><Bone>0.03%</Bone></span>
    <span className="stack num net"><b><Bone>+8.59%</Bone></b><span className="sub only-narrow">{say("hasil LP", "LP return")}</span></span>
    <span className="num tvl"><Bone>$100K</Bone></span>
    <span className="num volume"><Bone>$1.24M</Bone></span>
    <span className="num traders"><Bone>5.48K</Bone></span>
    <span className="trend"><i className="sparkline bone" /></span>
  </li>
)

const summary = ({ generatedAt, pools, scanned }: ScreenResult): string => {
  const verified = pools.filter(({ verification }) => verification.kind === "verified").length
  const time = new Date(generatedAt).toLocaleTimeString(say("id-ID", "en-GB"), { hour: "2-digit", minute: "2-digit" })
  return say(`${scanned} pool, ${verified} cocok dengan chain, ${time}`, `${scanned} pools, ${verified} match the chain, ${time}`)
}

interface ScreenPageProps {
  readonly remote: Remote<ScreenResult>
  /** Alamat pool atau token yang laporannya sedang terbuka. */
  readonly selected: string | null
  readonly onSelect: (assessment: PoolAssessment) => void
}

export const ScreenPage = ({ onSelect, remote, selected }: ScreenPageProps) => {
  const [verdict, setVerdict] = useSavedChoice("verdict", VERDICT_TABS, "semua")
  const [sort, setSort] = useSavedChoice("sort", SORT_KEYS, "score")
  const [filters, setFilters] = useState(loadFilters)
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const { data, error, isLoading, reload } = remote

  const matching = useMemo(() => (data === null ? [] : applyFilters(data.pools, filters, data.generatedAt)), [data, filters])
  const visible = useMemo(() => {
    const chosen = matching.filter((assessment) => verdict === "semua" || assessment.verdict === verdict)
    return sort === "score" ? chosen : chosen.toSorted((a, b) => SORTS[sort].read(b) - SORTS[sort].read(a))
  }, [matching, sort, verdict])

  const shown = visible.slice(0, limit)
  const rows = useGlide(shown.map(({ pool }) => pool.address))
  const isFirstLoad = data === null && error === null
  const filterCount = countFilters(filters)
  const countOf = (tab: VerdictTab): ReactNode =>
    data === null ? <Bone>00</Bone> : tab === "semua" ? matching.length : matching.filter((assessment) => assessment.verdict === tab).length
  const chooseVerdict = (tab: VerdictTab) => {
    setVerdict(tab)
    setLimit(PAGE_SIZE)
  }
  const change = (next: typeof filters) => {
    setFilters(next)
    saveFilters(next)
  }

  return (
    <>
      <PullToRefresh isLoading={isLoading} onRefresh={reload} />
      <PageHead title="Screening">
        {data === null ? say("Membaca pool dari Meteora dan Solana", "Reading pools from Meteora and Solana") : summary(data)}
      </PageHead>

      <div className="toolbar">
        <div className="controls">
          <Menu
            className="status-menu"
            label="Status"
            options={VERDICT_TABS.map((tab) => ({
              key: tab,
              content: <Choice isActive={tab === verdict}><i className={`dot ${tabTone(tab)}`} /><span>{tabLabel(tab)}</span><span className="muted num">{countOf(tab)}</span></Choice>
            }))}
            selected={verdict}
            onChoose={chooseVerdict}
          >
            <i className={`dot ${tabTone(verdict)}`} /><span className="name">{tabLabel(verdict)}</span>
          </Menu>
          <Menu
            className="sort-menu"
            label={say("Urutkan", "Sort by")}
            options={SORT_KEYS.map((key) => ({ key, content: <Choice isActive={key === sort}><span>{tell(SORTS[key].label)}</span></Choice> }))}
            selected={sort}
            onChoose={setSort}
          >
            <span className="name">{tell(SORTS[sort].label)}</span>
          </Menu>
          <button type="button" className="round" aria-label="Filter" onClick={() => setIsFilterOpen(true)}>
            <Icon name="filter" />{filterCount > 0 ? <span className="count">{filterCount}</span> : null}
          </button>
        </div>
      </div>

      {error === null ? null : <Notice isFloating={data !== null} onRetry={reload}>{tell(error)}{data === null ? null : ` ${say("Menampilkan data terakhir.", "Showing the last data.")}`}</Notice>}
      {data !== null && visible.length === 0
        ? (
          <Notice>
            {say("Tidak ada pool yang cocok.", "No matching pools.")}
            {filterCount > 0 ? <button type="button" className="button" onClick={() => change(NO_FILTERS)}>{say("Reset filter", "Reset filters")}</button> : null}
          </Notice>
        )
        : null}
      {visible.length === 0 && !isFirstLoad ? null : (
        <div className="pool-table">
          <div className="pool-head" aria-hidden="true">
            <span>Pool</span><span>Verdict</span><span className="num">{say("Skor", "Score")}</span><span className="num">{say("Fee/TVL 24j", "Fee/TVL 24h")}</span>
            <span className="num hour">{say("1 jam", "1h")}</span><span className="num">{say("Hasil LP", "LP return")}</span><span className="num tvl">TVL</span>
            <span className="num volume">{say("Volume 24j", "Volume 24h")}</span><span className="num traders">{say("Trader", "Traders")}</span><span className="trend">{say("Harga 24j", "Price 24h")}</span>
          </div>
          <ul ref={rows} aria-busy={isFirstLoad}>
            {isFirstLoad ? Array.from({ length: 12 }, (_, i) => <PoolRowSkeleton key={i} />) : null}
            {shown.map((assessment, i) => (
              <PoolRow
                // Kunci per urutan: saat peringkat berubah, isi baris berganti di tempat dan useGlide menggeser gambarnya.
                key={i}
                assessment={assessment}
                now={data?.generatedAt ?? 0}
                isSelected={selected === assessment.pool.address || selected === assessment.pool.base.address}
                onSelect={() => onSelect(assessment)}
              />
            ))}
          </ul>
          {visible.length > limit
            ? <button type="button" className="button more" onClick={() => setLimit(limit + PAGE_SIZE)}>{say("Tampilkan", "Show")} {Math.min(PAGE_SIZE, visible.length - limit)} {say("pool lagi", "more pools")}</button>
            : null}
        </div>
      )}
      {isFilterOpen
        ? <FilterSheet filters={filters} matchCount={matching.length} onChange={change} onClose={() => setIsFilterOpen(false)} />
        : null}
    </>
  )
}
