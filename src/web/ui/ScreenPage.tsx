import { useCallback, useMemo, useState } from "react"
import { memoLocalized as memo } from "./language.tsx"
import type { ScreenResult } from "../../domain/Report.ts"
import { type Remote, type SelectPool, useSavedChoice, useSavedSorting } from "./data.ts"
import { FilterSheet } from "./filters.tsx"
import { applyFilters, countFilters, type Filters, NO_FILTERS } from "./poolFilters.ts"
import { PullToRefresh } from "./PullToRefresh.tsx"
import { Bone, Icon, Notice } from "./parts.tsx"
import { PoolTable } from "./PoolTable.tsx"
import { words } from "../../domain/Words.ts"
import { PageHead } from "./PageHead.tsx"
import { say, tell } from "../../report/language.ts"
import { useLanguage } from "./language.tsx"
import { ListControls, VERDICT_TABS, type VerdictTab } from "./ListControls.tsx"
import { SORT_KEYS, SORTS, sortPools } from "./poolSort.ts"
import { BubbleMap, BubbleSkeleton, screenCriteria, usePoolView, ViewControl } from "./BubbleMap.tsx"
import { PoolHeatmap } from "./PoolHeatmap.tsx"

const PAGE_SIZE = 40

/** Hitungan verifikasi hanya muncul kalau ada pool yang belum cocok. Selebihnya cukup satu tanda centang. */
const Summary = ({ result: { generatedAt, pools, scanned } }: { result: ScreenResult }) => {
  const unverified = pools.filter(({ verification }) => verification.kind !== "verified").length
  const time = new Date(generatedAt).toLocaleTimeString(say("id-ID", "en-GB"), { hour: "2-digit", minute: "2-digit" })
  return (
    <span className="summary">
      <span className="summary-count"><b>{scanned}</b> {say("pool", scanned === 1 ? "pool" : "pools")}</span>
      {pools.length === 0 ? null : unverified === 0
        ? <span className="summary-chip good"><Icon name="check" />{say("Cocok dengan Solana", "Verified on Solana")}</span>
        : <span className="summary-chip warn">{unverified} {say("belum terverifikasi", "not verified")}</span>}
      <span className="summary-time">{say("Diperbarui", "Updated")} {time}</span>
    </span>
  )
}

interface ScreenPageProps {
  readonly remote: Remote<ScreenResult>
  readonly filters: Filters
  readonly onFiltersChange: (filters: Filters) => void
  /** Alamat pool atau token yang laporannya sedang terbuka. */
  readonly selected: string | null
  readonly onSelect: SelectPool
}

export const ScreenPage = memo(({ filters, onFiltersChange, onSelect, remote, selected }: ScreenPageProps) => {
  const language = useLanguage()
  const [view, setView] = usePoolView("screen")
  const [verdict, setVerdict] = useSavedChoice("verdict", VERDICT_TABS, "semua")
  const { cycle, flip, reset, sorting, toggle } = useSavedSorting("sorting", SORTS)
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const { data, error, isLoading, reload } = remote

  const matching = useMemo(() => (data === null ? [] : applyFilters(data.pools, filters, data.generatedAt)), [data, filters])
  const visible = useMemo(() => {
    const chosen = matching.filter((assessment) => verdict === "semua" || assessment.verdict === verdict)
    return sortPools(chosen, sorting)
  }, [matching, sorting, verdict])

  const shown = useMemo(() => visible.slice(0, limit), [visible, limit])
  const isFirstLoad = data === null && error === null
  const filterCount = countFilters(filters)
  const countOf = useCallback((tab: VerdictTab) =>
    data === null ? <Bone>00</Bone> : tab === "semua" ? matching.length : matching.filter((assessment) => assessment.verdict === tab).length,
  [data, matching])
  const chooseVerdict = useCallback((tab: VerdictTab) => {
    setVerdict(tab)
    setLimit(PAGE_SIZE)
  }, [setVerdict])
  const change = onFiltersChange
  const more = useMemo(() => (visible.length <= limit
    ? null
    : <button type="button" className="button more" onClick={() => setLimit((current) => current + PAGE_SIZE)}>{say("Tampilkan", "Show")} {Math.min(PAGE_SIZE, visible.length - limit)} {say("pool lagi", "more pools")}</button>),
  [visible.length, limit, language])

  return (
    <>
      <PullToRefresh isLoading={isLoading} onRefresh={reload} />
      <PageHead title="Screening">
        {data === null ? say("Membaca pool dari Meteora dan Solana", "Reading pools from Meteora and Solana") : <Summary result={data} />}
      </PageHead>

      <ListControls
        viewControl={<ViewControl view={view} onChange={setView} allowHeatmap />}
        verdict={verdict}
        countOf={countOf}
        onVerdict={chooseVerdict}
        sorts={SORTS}
        sortKeys={SORT_KEYS}
        sorting={sorting}
        defaultSort={words("Bawaan", "Default")}
        onSort={toggle}
        onFlipSort={flip}
        onResetSort={reset}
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
      {view === "heatmap" && (isFirstLoad || visible.length > 0) ? <><PoolHeatmap pools={visible} loading={isFirstLoad} onSelect={onSelect} /></> : view === "bubbles" && isFirstLoad ? <BubbleSkeleton /> : view === "bubbles" && visible.length > 0 ? (
        <>
          <BubbleMap items={shown.map((assessment) => ({ assessment, volume: assessment.pool.day.volume }))} criteria={screenCriteria(sorting)} filters={filters} now={data?.generatedAt ?? 0} onSelect={onSelect} selected={selected} />
          {more}
        </>
      ) : visible.length === 0 && !isFirstLoad ? null : (
        <PoolTable pools={shown} now={data?.generatedAt ?? 0} skeletons={isFirstLoad ? 12 : 0} selected={selected} sorting={sorting} onSort={cycle} onSelect={onSelect}>
          {more}
        </PoolTable>
      )}
      {isFilterOpen
        ? <FilterSheet filters={filters} matchCount={matching.length} onChange={change} onClose={() => setIsFilterOpen(false)} />
        : null}
    </>
  )
})
