import { type ReactNode, useMemo, useState } from "react"
import type { PoolAssessment } from "../../domain/Assessment.ts"
import { groupHits, TOKEN_GROUPS, type RadarHit, type RadarResult, type SignalKind, type TokenGroup } from "../../domain/Radar.ts"
import { compact, percent, usd } from "../../report/format.ts"
import { netResult, resultLabel } from "../../report/summary.ts"
import { type Remote, useSavedChoice } from "./data.ts"
import { FilterSheet } from "./filters.tsx"
import { applyRadarFilters, countFilters, loadFilters, saveFilters } from "./poolFilters.ts"
import { ListControls, VERDICT_TABS, type VerdictTab } from "./ListControls.tsx"
import { DIRECTIONS, flip, RADAR_SORT_KEYS, RADAR_SORTS, type RadarSortKey, sortHits } from "./poolSort.ts"
import { PullToRefresh } from "./PullToRefresh.tsx"
import { AgeBadge, Bone, FeeBadge, Notice, PageHead, PoolIcons, PoolName, StepBadge, toneOf, VerdictBadge } from "./parts.tsx"
import { type Words, words } from "../../domain/Words.ts"
import { say, tell } from "../../report/language.ts"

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

const HitCard = ({ hit: { assessment, pulse, signals }, now, onSelect }: { hit: RadarHit; now: number; onSelect: () => void }) => {
  const { estimate, pool, score, verdict } = assessment
  return (
    <li>
      <button type="button" className="hit" onClick={onSelect}>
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
}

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

export const RadarPage = ({ onSelect, remote }: { remote: Remote<RadarResult>; onSelect: (assessment: PoolAssessment) => void }) => {
  const { data, error, isLoading, reload } = remote
  const [verdict, setVerdict] = useSavedChoice("radarVerdict", VERDICT_TABS, "semua")
  const [sort, setSort] = useSavedChoice("radarSort", RADAR_SORT_KEYS, "signal")
  const [direction, setDirection] = useSavedChoice("radarDirection", DIRECTIONS, RADAR_SORTS[sort].first)
  const [filters, setFilters] = useState(() => loadFilters("binar.radarFilters"))
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const isFirstLoad = data === null && error === null

  const matching = useMemo(
    () => (data === null ? [] : applyRadarFilters(sortHits(data.hits, sort, direction), filters, data.generatedAt)),
    [data, direction, filters, sort]
  )
  const isShown = (tab: VerdictTab) => ({ assessment }: RadarHit) => tab === "semua" || assessment.verdict === tab
  const filterCount = countFilters(filters)
  const isNarrowed = filterCount > 0 || verdict !== "semua"
  const chooseSort = (key: RadarSortKey) => {
    setSort(key)
    setDirection(key === sort ? flip(direction) : RADAR_SORTS[key].first)
  }
  const change = (next: typeof filters) => {
    setFilters(next)
    saveFilters("binar.radarFilters", next)
  }
  return (
    <>
      <PullToRefresh isLoading={isLoading} onRefresh={reload} />
      <PageHead title="Radar" />
      <ListControls
        verdict={verdict}
        countOf={(tab) => (data === null ? <Bone>00</Bone> : matching.filter(isShown(tab)).length)}
        onVerdict={setVerdict}
        sorts={RADAR_SORTS}
        sortKeys={RADAR_SORT_KEYS}
        sort={sort}
        direction={direction}
        onSort={chooseSort}
        filterCount={filterCount}
        onFilter={() => setIsFilterOpen(true)}
      />
      {error === null ? null : <Notice isFloating={data !== null} onRetry={reload}>{tell(error)}{data === null ? null : ` ${say("Yang tampil masih data terakhir.", "You're seeing the last loaded data.")}`}</Notice>}
      <div className="board">
        {isFirstLoad
          ? TOKEN_GROUPS.map((group) => (
            <section key={group} className="column">
              <h2>{tell(GROUPS[group])}<span className="count"><Bone>0</Bone></span></h2>
              <ul aria-busy="true">{Array.from({ length: 3 }, (_, i) => <HitSkeleton key={i} />)}</ul>
            </section>
          ))
          : null}
        {data === null ? null : groupHits({ generatedAt: data.generatedAt, hits: matching.filter(isShown(verdict)) }).map(({ group, hits }) => (
          <section key={group} className="column" aria-labelledby={`group-${group}`}>
            <h2 id={`group-${group}`}>{tell(GROUPS[group])}<span className="count">{hits.length}</span></h2>
            {hits.length === 0 ? <p className="empty">{isNarrowed ? say("Tidak ada yang cocok", "No matches") : say("Belum ada lonjakan", "No spikes right now")}</p> : null}
            <ul aria-busy="false">
              {hits.map((hit) => (
                <HitCard key={hit.assessment.pool.address} hit={hit} now={data.generatedAt} onSelect={() => onSelect(hit.assessment)} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {isFilterOpen
        ? <FilterSheet hasPulse filters={filters} matchCount={matching.length} onChange={change} onClose={() => setIsFilterOpen(false)} />
        : null}
    </>
  )
}
