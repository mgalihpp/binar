import { type ComponentProps, type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react"
import { memoLocalized as memo } from "./language.tsx"
import { groupHits, type RadarHit, type RadarResult, type SignalKind, type TokenGroup } from "../../domain/Radar.ts"
import { compact, percent, usd } from "../../report/format.ts"
import { netResult, resultLabel } from "../../report/summary.ts"
import { type Remote, type SelectPool, useSavedChoice, useSavedSorting } from "./data.ts"
import { FilterSheet } from "./filters.tsx"
import { applyRadarFilters, countFilters, loadFilters, saveFilters } from "./poolFilters.ts"
import { useLanguage } from "./language.tsx"
import { ListControls, VERDICT_TABS, type VerdictTab } from "./ListControls.tsx"
import { useBoardOrder } from "./boardOrder.ts"
import { RADAR_SORT_KEYS, RADAR_SORTS, sortHits } from "./poolSort.ts"
import { type OpenPoolMenu, usePoolMenu } from "./PoolMenu.tsx"
import { PullToRefresh } from "./PullToRefresh.tsx"
import { useSidewaysWheel } from "./sidewaysWheel.ts"
import { AgeBadge, Bone, FeeBadge, Icon, Notice, PoolIcons, PoolName, StepBadge, toneOf, VerdictBadge } from "./parts.tsx"
import { type Words, words } from "../../domain/Words.ts"
import { PageHead } from "./PageHead.tsx"
import { say, tell } from "../../report/language.ts"
import { BubbleMap, radarCriteria, usePoolView, ViewControl } from "./BubbleMap.tsx"

const SIGNALS: Record<SignalKind, { readonly short: Words; readonly full: Words }> = {
  "volume-spike": { short: words("Volume", "Volume"), full: words("Volume melonjak", "Volume spike") },
  "lp-rush": { short: words("LP", "LP"), full: words("Ramai buka LP", "LP rush") },
  "new-pool": { short: words("Pool baru", "New pool"), full: words("Pool baru ramai", "Busy new pool") }
}

const GROUPS: Record<TokenGroup, Words> = {
  new: words("Koin baru, maks 7 hari", "New coins, 7 days max"),
  meme: words("Koin meme", "Meme coins"),
  other: words("Koin lain", "Other coins"),
  major: words("Koin besar", "Major coins"),
  stock: words("Saham token", "Tokenized stocks")
}

const factLabels = () => ["Volume", say("LP baru", "New LPs"), say("Trader", "Traders"), say("Setoran", "Net in"), "Fee/TVL", say("Hasil LP", "LP return"), "TVL", say("Skor", "Score")]

const HitFacts = ({ values }: { values: ReadonlyArray<ReactNode> }) => (
  <dl className="hit-facts">{factLabels().map((label, i) => <div key={label}><dt>{label}</dt><dd>{values[i]}</dd></div>)}</dl>
)

// Handler dibuat di dalam kartu dari callback yang stabil, supaya memo bisa menahan kartu yang tidak berubah saat papan digeser.
const HitCard = memo(({ hit: { assessment, pulse, signals }, now, onOpenMenu, onSelect }: { hit: RadarHit; now: number; onSelect: SelectPool; onOpenMenu: OpenPoolMenu }) => {
  const { estimate, pool, score, verdict } = assessment
  return (
    <li>
      <button type="button" className="hit" onClick={() => onSelect(assessment)} onContextMenu={(event) => onOpenMenu(assessment, event)}>
        <span className="who">
          <PoolIcons pool={pool} />
          <span className="stack"><PoolName pool={pool} /><span className="sub"><StepBadge pool={pool} /><FeeBadge pool={pool} /><AgeBadge pool={pool} now={now} /></span></span>
        </span>
        <span className="signals">
          {signals.map(({ kind, ratio }) => (
            <span key={kind} className={`signal ${kind}`} title={tell(SIGNALS[kind].full)}>{tell(SIGNALS[kind].short)}{ratio === null ? null : <b>{ratio.toFixed(1)}x</b>}</span>
          ))}
          <VerdictBadge verdict={verdict} />
        </span>
        <HitFacts
          values={[
            usd(pulse.volume),
            compact(pulse.positionsCreated),
            compact(pulse.uniqueTraders),
            <span className={toneOf(pulse.netDeposits)}>{usd(pulse.netDeposits)}</span>,
            percent(pulse.feeTvlPct),
            <span className={toneOf(estimate?.netPct ?? 0)} title={resultLabel(assessment, now)}>{estimate === null ? "n/a" : netResult(assessment)}</span>,
            usd(pool.tvl),
            score.toFixed(0)
          ]}
        />
      </button>
    </li>
  )
})

const HitSkeleton = () => (
  <li aria-hidden="true">
    <div className="hit">
      <span className="who">
        <span className="pool-icons"><i className="token-icon bone" /><i className="token-icon bone" /></span>
        <span className="stack"><b className="name"><Bone>TOKEN/SOL</Bone></b><span className="sub"><span className="stat-badge bone">100</span><span className="stat-badge bone">0.25%</span><span className="stat-badge bone">3h</span></span></span>
      </span>
      <span className="signals"><span className="signal bone">Volume 4.2x</span><span className="badge bone">{say("Pantau dulu", "Watch first")}</span></span>
      <HitFacts values={factLabels().map(() => <Bone>$2.4K</Bone>)} />
    </div>
  </li>
)

const FittedBubbles = memo(({ hits, ...props }: Omit<ComponentProps<typeof BubbleMap>, "maxHeight" | "items"> & { hits: ReadonlyArray<RadarHit> }) => {
  const frame = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(160)
  const items = useMemo(() => hits.map((hit) => ({ assessment: hit.assessment, pulse: hit.pulse, volume: hit.pulse.volume, hit })), [hits])
  useLayoutEffect(() => {
    const element = frame.current
    if (element === null) return
    const resize = () => setHeight(Math.max(1, Math.floor(element.clientHeight)))
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return <div className="radar-bubble-fit" ref={frame}><BubbleMap {...props} items={items} maxHeight={Math.max(52, height - 16)} /></div>
})

export const RadarPage = memo(({ onSelect, remote }: { remote: Remote<RadarResult>; onSelect: SelectPool }) => {
  useLanguage()
  const [view, setView] = usePoolView("radar")
  const { data, error, isLoading, reload } = remote
  const [verdict, setVerdict] = useSavedChoice("radarVerdict", VERDICT_TABS, "semua")
  const { flip, reset, sorting, toggle } = useSavedSorting("radarSorting", RADAR_SORTS)
  const bubbleCriteria = useMemo(() => radarCriteria(sorting), [sorting])
  const [filters, setFilters] = useState(() => loadFilters("tideonix.radarFilters"))
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const board = useRef<HTMLDivElement>(null)
  useSidewaysWheel(board)
  const { dragged, nudge, order, shiftOf, start } = useBoardOrder(board)
  const { menu, openMenu } = usePoolMenu(onSelect)
  const isFirstLoad = data === null && error === null

  const matching = useMemo(
    () => (data === null ? [] : applyRadarFilters(sortHits(data.hits, sorting), filters, data.generatedAt)),
    [data, filters, sorting]
  )
  const isShown = (tab: VerdictTab) => ({ assessment }: RadarHit) => tab === "semua" || assessment.verdict === tab
  const filterCount = countFilters(filters)
  const isNarrowed = filterCount > 0 || verdict !== "semua"
  const change = useCallback((next: typeof filters) => {
    setFilters(next)
    saveFilters("tideonix.radarFilters", next)
  }, [])
  const countOf = useCallback((tab: VerdictTab) => (data === null ? <Bone>00</Bone> : matching.filter(isShown(tab)).length), [data, matching])
  // Pengelompokan tidak dihitung ulang saat kolom digeser; yang berubah hanya transformasinya.
  const columns = useMemo(() => (data === null ? [] : groupHits({ generatedAt: data.generatedAt, hits: matching.filter(isShown(verdict)) }).toSorted((a, b) => order.indexOf(a.group) - order.indexOf(b.group))), [data, matching, verdict, order])
  const heading = (group: TokenGroup, count: ReactNode) => (
    <h2 id={`group-${group}`} title={say("Geser untuk mengubah urutan", "Drag to reorder")} onPointerDown={(event) => start(group, event)}>
      <button type="button" className="grip"
        aria-label={say(`Pindahkan kolom ${tell(GROUPS[group])} dengan panah kiri atau kanan`, `Move the ${tell(GROUPS[group])} column with the left or right arrow`)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
          event.preventDefault()
          const grip = event.currentTarget
          nudge(group, event.key === "ArrowLeft" ? -1 : 1)
          requestAnimationFrame(() => { grip.focus(); grip.scrollIntoView({ inline: "nearest", block: "nearest" }) })
        }}
      ><Icon name="grip" /></button>
      <span className="column-name">{tell(GROUPS[group])}</span><span className="count">{count}</span>
    </h2>
  )
  return (
    <>
      <PullToRefresh isLoading={isLoading} onRefresh={reload} />
      <PageHead title="Radar" />
      <ListControls
        viewControl={<ViewControl view={view} onChange={setView} />}
        verdict={verdict}
        countOf={countOf}
        onVerdict={setVerdict}
        sorts={RADAR_SORTS}
        sortKeys={RADAR_SORT_KEYS}
        sorting={sorting}
        defaultSort={words("Sinyal", "Signals")}
        onSort={toggle}
        onFlipSort={flip}
        onResetSort={reset}
        filterCount={filterCount}
        onFilter={() => setIsFilterOpen(true)}
      />
      {error === null ? null : <Notice isFloating={data !== null} onRetry={reload}>{tell(error)}{data === null ? null : ` ${say("Yang tampil masih data terakhir.", "You're seeing the last loaded data.")}`}</Notice>}
      {view === "bubbles" && !isFirstLoad && data !== null ? (
        <>
        <div className="board radar-bubble-board" ref={board} data-dragging={dragged === null ? undefined : ""}>
          {columns.map(({ group, hits }) => (
            <section key={group} className="column radar-bubble-column" aria-labelledby={`group-${group}`} data-dragged={dragged === group ? "" : undefined} style={{ transform: shiftOf(group) }}>
              {heading(group, hits.length)}
              <div className="radar-bubble-scroll">
              {hits.length === 0
                ? <p className="empty">{isNarrowed ? say("Tidak ada yang cocok", "No matches") : say("Belum ada lonjakan", "No spikes right now")}</p>
                : <FittedBubbles hits={hits} criteria={bubbleCriteria} filters={filters} now={data.generatedAt} hasPulse onSelect={onSelect} />}
              </div>
            </section>
          ))}
        </div>
        </>
      ) : <div className="board" ref={board} data-dragging={dragged === null ? undefined : ""}>
        {isFirstLoad
          ? order.map((group) => (
            <section key={group} className="column">
              <h2>{tell(GROUPS[group])}<span className="count"><Bone>0</Bone></span></h2>
              <ul aria-busy="true">{Array.from({ length: 3 }, (_, i) => <HitSkeleton key={i} />)}</ul>
            </section>
          ))
          : null}
        {data === null ? null : columns.map(({ group, hits }) => (
          <section key={group} className="column" aria-labelledby={`group-${group}`} data-dragged={dragged === group ? "" : undefined} style={{ transform: shiftOf(group) }}>
            {heading(group, hits.length)}
            {hits.length === 0 ? <p className="empty">{isNarrowed ? say("Tidak ada yang cocok", "No matches") : say("Belum ada lonjakan", "No spikes right now")}</p> : null}
            <ul aria-busy="false">
              {hits.map((hit) => (
                <HitCard key={hit.assessment.pool.address} hit={hit} now={data.generatedAt} onSelect={onSelect} onOpenMenu={openMenu} />
              ))}
            </ul>
          </section>
        ))}
      </div>}
      {menu}
      {isFilterOpen
        ? <FilterSheet hasPulse filters={filters} matchCount={matching.length} onChange={change} onClose={() => setIsFilterOpen(false)} />
        : null}
    </>
  )
})
