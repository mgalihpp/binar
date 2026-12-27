import { type ReactNode } from "react"
import { memoLocalized as memo } from "./language.tsx"
import type { PoolAssessment } from "../../domain/Assessment.ts"
import { compact, percent, usd } from "../../report/format.ts"
import { say, tell } from "../../report/language.ts"
import { netResult } from "../../report/summary.ts"
import { Sparkline } from "./charts.tsx"
import { ARROWS } from "./ListControls.tsx"
import type { SelectPool } from "./data.ts"
import { useGlide } from "./motion.ts"
import { AgeBadge, Bone, FeeBadge, Icon, PoolIcons, PoolName, StepBadge, toneOf, TvlBadge, VerdictBadge } from "./parts.tsx"
import { type OpenPoolMenu, usePoolMenu } from "./PoolMenu.tsx"
import { type Direction, hourFee, type SortKey, SORTS, type Sorting } from "./poolSort.ts"

/** Satu angka di baris pool. Labelnya hanya tampil di layar sempit, karena di sana tabelnya tanpa header. */
const Cell = ({ children, className, of }: { of: SortKey; className: string; children: ReactNode }) => (
  <span className={`cell ${className}`}><span className="label only-narrow">{tell(SORTS[of].label)}</span>{children}</span>
)

interface PoolRowProps {
  readonly assessment: PoolAssessment
  readonly isSelected: boolean
  readonly now: number
  readonly onSelect: SelectPool
  readonly onOpenMenu: OpenPoolMenu
}

// Handler dibuat di dalam baris dari callback yang stabil, supaya memo bisa menahan baris yang tidak berubah.
const PoolRow = memo(({ assessment, isSelected, now, onOpenMenu, onSelect }: PoolRowProps) => {
  const { estimate, pool, score } = assessment
  return (
    <li>
      <button type="button" className="pool-row" aria-current={isSelected} onClick={() => onSelect(assessment)} onContextMenu={(event) => onOpenMenu(assessment, event)}>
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
})

interface SortHeadProps {
  readonly className: string
  readonly title: string
  /** `null` kalau kolom ini tidak ikut menentukan urutan. */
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

interface PoolTableProps {
  readonly pools: ReadonlyArray<PoolAssessment>
  readonly now: number
  /** Jumlah baris kerangka selama data pertama belum datang. */
  readonly skeletons: number
  /** Alamat pool atau token yang laporannya sedang terbuka. */
  readonly selected: string | null
  readonly sorting: Sorting<SortKey>
  readonly onSort: (key: SortKey) => void
  readonly onSelect: SelectPool
  readonly children?: ReactNode
}

/** Dipakai Screening dan Watchlist. */
export const PoolTable = memo(({ children, now, onSelect, onSort, pools, selected, skeletons, sorting }: PoolTableProps) => {
  const rows = useGlide(pools.map(({ pool }) => pool.address))
  const { menu, openMenu } = usePoolMenu(onSelect)
  const head = (key: SortKey, className: string, title = tell(SORTS[key].label)) => (
    <SortHead className={className} title={title} direction={sorting[key] ?? null} onSort={() => onSort(key)} />
  )
  return (
    <div className="pool-table">
      <div className="pool-head" role="group" aria-label={say("Urutkan", "Sort by")}>
        {head("name", "", "Pool")}{head("verdict", "")}{head("score", "num")}{head("feeDay", "num")}{head("feeHour", "num hour")}
        {head("net", "num")}{head("tvl", "num tvl")}{head("volume", "num volume")}{head("traders", "num traders")}{head("price", "trend")}
      </div>
      <ul ref={rows} aria-busy={skeletons > 0}>
        {Array.from({ length: skeletons }, (_, i) => <PoolRowSkeleton key={`skeleton-${i}`} />)}
        {pools.map((assessment, i) => (
          <PoolRow
            // Kunci per urutan: saat peringkat berubah, isi baris berganti di tempat dan useGlide menggeser gambarnya.
            key={i}
            assessment={assessment}
            now={now}
            isSelected={selected === assessment.pool.address || selected === assessment.pool.base.address}
            onSelect={onSelect}
            onOpenMenu={openMenu}
          />
        ))}
      </ul>
      {children}
      {menu}
    </div>
  )
})
