import { type ReactNode, useMemo, useState } from "react"
import type { PoolAssessment } from "../../domain/Assessment.ts"
import type { ScreenResult } from "../../domain/Report.ts"
import { compact, percent, usd } from "../../report/format.ts"
import { netResult } from "../../report/summary.ts"
import { Sparkline } from "./charts.tsx"
import { type Remote, useSavedChoice } from "./data.ts"
import { FilterSheet } from "./filters.tsx"
import { applyFilters, countFilters, loadFilters, NO_FILTERS, saveFilters } from "./poolFilters.ts"
import { PullToRefresh } from "./PullToRefresh.tsx"
import { AgeBadge, Bone, FeeBadge, Icon, Notice, PageHead, PoolIcons, PoolName, StepBadge, toneOf, TvlBadge, VerdictBadge } from "./parts.tsx"
import { say, tell } from "../../report/language.ts"
import { ARROWS, ListControls, VERDICT_TABS, type VerdictTab } from "./ListControls.tsx"
import { useGlide } from "./motion.ts"
import { type Direction, DIRECTIONS, flip, hourFee, SORT_KEYS, type SortKey, SORTS, sortPools } from "./poolSort.ts"

const PAGE_SIZE = 40

/** Satu angka di baris pool. Labelnya hanya tampil di layar sempit, karena di sana tabelnya tanpa header. */
const Cell = ({ children, className, of }: { of: SortKey; className: string; children: ReactNode }) => (
  <span className={`cell ${className}`}><span className="label only-narrow">{tell(SORTS[of].label)}</span>{children}</span>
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
            <PoolName pool={pool} />
            <span className="sub"><StepBadge pool={pool} /><FeeBadge pool={pool} /><TvlBadge pool={pool} className="only-narrow" /><AgeBadge pool={pool} now={now} /></span>
          </span>
        </span>
        <span className="verdict"><VerdictBadge verdict={assessment.verdict} /></span>
        <Cell of="score" className="score"><b>{score.toFixed(0)}</b></Cell>
        <Cell of="feeDay" className="fee"><b>{percent(pool.day.feeTvlPct)}</b></Cell>
        <Cell of="feeHour" className="hour">{percent(hourFee(assessment))}</Cell>
        <Cell of="net" className={`net ${toneOf(estimate?.netPct ?? 0)}`}><b>{netResult(assessment)}</b></Cell>
        <Cell of="tvl" className="tvl">{usd(pool.tvl)}</Cell>
        <Cell of="volume" className="volume">{usd(pool.day.volume)}</Cell>
        <Cell of="traders" className="traders">{compact(pool.day.uniqueTraders)}</Cell>
        <Cell of="price" className="trend"><Sparkline points={pool.day.priceTrend} width={84} height={28} /></Cell>
      </button>
    </li>
  )
}

interface SortHeadProps {
  readonly className: string
  readonly title: string
  /** `null` kalau tabel sedang diurutkan menurut kolom lain. */
  readonly direction: Direction | null
  readonly onSort: () => void
}

const SortHead = ({ className, direction, onSort, title }: SortHeadProps) => {
  const state = direction === null ? "" : direction === "asc" ? say(", menaik", ", ascending") : say(", menurun", ", descending")
  return (
    <span className={className}>
      <button type="button" aria-pressed={direction !== null} aria-label={`${title}${state}`} onClick={onSort}>
        {title}<Icon name={ARROWS[direction ?? "desc"]} />
      </button>
    </span>
  )
}

const PoolRowSkeleton = () => (
  <li className="pool-row" aria-hidden="true">
    <span className="who">
      <span className="pool-icons"><i className="token-icon bone" /><i className="token-icon bone" /></span>
      <span className="stack"><b className="name"><Bone>TOKEN/SOL</Bone></b><span className="sub"><Bone>{say("Bin 100, fee 2.00%, 3 hari", "Bin 100, fee 2.00%, 3 days")}</Bone></span></span>
    </span>
    <span className="verdict"><span className="badge bone">{say("Pantau dulu", "Watch first")}</span></span>
    <Cell of="score" className="score"><b><Bone>87</Bone></b></Cell>
    <Cell of="feeDay" className="fee"><b><Bone>6.69%</Bone></b></Cell>
    <Cell of="feeHour" className="hour"><Bone>0.03%</Bone></Cell>
    <Cell of="net" className="net"><b><Bone>+8.59%</Bone></b></Cell>
    <Cell of="tvl" className="tvl"><Bone>$100K</Bone></Cell>
    <Cell of="volume" className="volume"><Bone>$1.24M</Bone></Cell>
    <Cell of="traders" className="traders"><Bone>5.48K</Bone></Cell>
    <Cell of="price" className="trend"><i className="sparkline bone" /></Cell>
  </li>
)

/** Hitungan verifikasi hanya muncul kalau ada pool yang belum cocok. Selebihnya cukup satu tanda centang. */
const Summary = ({ result: { generatedAt, pools, scanned } }: { result: ScreenResult }) => {
  const unverified = pools.filter(({ verification }) => verification.kind !== "verified").length
  const time = new Date(generatedAt).toLocaleTimeString(say("id-ID", "en-GB"), { hour: "2-digit", minute: "2-digit" })
  return (
    <span className="summary">
      <span>{scanned} {say("pool", scanned === 1 ? "pool" : "pools")}</span>
      {pools.length === 0 ? null : unverified === 0
        ? <span className="good"><Icon name="check" />{say("Cocok dengan Solana", "Verified on Solana")}</span>
        : <span className="warn">{unverified} {say("belum terverifikasi", "not verified")}</span>}
      <span>{say("Diperbarui", "Updated")} {time}</span>
    </span>
  )
}

interface ScreenPageProps {
  readonly remote: Remote<ScreenResult>
  /** Alamat pool atau token yang laporannya sedang terbuka. */
  readonly selected: string | null
  readonly onSelect: (assessment: PoolAssessment) => void
}

export const ScreenPage = ({ onSelect, remote, selected }: ScreenPageProps) => {
  const [verdict, setVerdict] = useSavedChoice("verdict", VERDICT_TABS, "semua")
  const [sort, setSort] = useSavedChoice("sort", SORT_KEYS, "verdict")
  const [direction, setDirection] = useSavedChoice("direction", DIRECTIONS, SORTS[sort].first)
  const [filters, setFilters] = useState(() => loadFilters("binar.filters"))
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const { data, error, isLoading, reload } = remote

  const matching = useMemo(() => (data === null ? [] : applyFilters(data.pools, filters, data.generatedAt)), [data, filters])
  const visible = useMemo(() => {
    const chosen = matching.filter((assessment) => verdict === "semua" || assessment.verdict === verdict)
    return sortPools(chosen, sort, direction)
  }, [direction, matching, sort, verdict])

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
  /** Memilih urutan yang sedang aktif membalik arahnya. */
  const chooseSort = (key: SortKey) => {
    setSort(key)
    setDirection(key === sort ? flip(direction) : SORTS[key].first)
  }
  const head = (key: SortKey, className: string, title = tell(SORTS[key].label)) => (
    <SortHead className={className} title={title} direction={key === sort ? direction : null} onSort={() => chooseSort(key)} />
  )
  const change = (next: typeof filters) => {
    setFilters(next)
    saveFilters("binar.filters", next)
  }

  return (
    <>
      <PullToRefresh isLoading={isLoading} onRefresh={reload} />
      <PageHead title="Screening">
        {data === null ? say("Membaca pool dari Meteora dan Solana", "Reading pools from Meteora and Solana") : <Summary result={data} />}
      </PageHead>

      <ListControls
        verdict={verdict}
        countOf={countOf}
        onVerdict={chooseVerdict}
        sorts={SORTS}
        sortKeys={SORT_KEYS}
        sort={sort}
        direction={direction}
        onSort={chooseSort}
        filterCount={filterCount}
        onFilter={() => setIsFilterOpen(true)}
      />

      {error === null ? null : <Notice isFloating={data !== null} onRetry={reload}>{tell(error)}{data === null ? null : ` ${say("Yang tampil masih data terakhir.", "You're seeing the last loaded data.")}`}</Notice>}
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
          <div className="pool-head" role="group" aria-label={say("Urutkan", "Sort by")}>
            {head("name", "", "Pool")}{head("verdict", "")}{head("score", "num")}{head("feeDay", "num")}{head("feeHour", "num hour")}
            {head("net", "num")}{head("tvl", "num tvl")}{head("volume", "num volume")}{head("traders", "num traders")}{head("price", "trend")}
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
