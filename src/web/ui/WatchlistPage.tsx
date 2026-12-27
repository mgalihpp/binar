import { useMemo, useRef } from "react"
import { memoLocalized as memo } from "./language.tsx"
import type { PoolsResult } from "../../domain/Report.ts"
import { say, tell } from "../../report/language.ts"
import { type Remote, type SelectPool, useSavedSorting } from "./data.ts"
import { PageHead } from "./PageHead.tsx"
import { Icon, Notice, PoolIcons } from "./parts.tsx"
import { sortPools, SORTS } from "./poolSort.ts"
import { PoolTable } from "./PoolTable.tsx"
import { PullToRefresh } from "./PullToRefresh.tsx"
import { toggleWatched, type Watched } from "./watchlist.ts"

/** Pool tersimpan yang tidak dikembalikan Meteora. Tetap tampil supaya bisa dibuka atau dihapus. */
const MissingRow = ({ entry, onOpen }: { entry: Watched; onOpen: () => void }) => (
  <li className="missing">
    <button type="button" className="result" onClick={onOpen}>
      <PoolIcons pool={{ base: entry, quote: entry.quote ?? { symbol: "", icon: "" } }} />
      <span className="stack"><b className="name">{entry.symbol}</b><span className="sub">{say("Data tidak tersedia", "Data unavailable")}, {entry.note}</span></span>
    </button>
    <button type="button" className="round" aria-label={say(`Hapus ${entry.symbol} dari watchlist`, `Remove ${entry.symbol} from watchlist`)} onClick={() => toggleWatched(entry)}><Icon name="close" /></button>
  </li>
)

interface WatchlistPageProps {
  readonly remote: Remote<PoolsResult>
  readonly watchlist: ReadonlyArray<Watched>
  readonly selected: string | null
  readonly onSelect: SelectPool
  readonly onInspect: (address: string) => void
}

export const WatchlistPage = memo(({ onInspect, onSelect, remote, selected, watchlist }: WatchlistPageProps) => {
  const { error, isLoading, reload } = remote
  const { cycle, sorting } = useSavedSorting("watchlistSorting", SORTS)
  // Menambah atau menghapus pool mengganti URL-nya; baris yang lama tetap tampil selagi data baru diambil.
  const latest = useRef(remote.data)
  if (remote.data !== null) latest.current = remote.data
  const data = remote.data ?? latest.current

  const { pools, missing } = useMemo(() => {
    const found = new Map(data?.pools.map((assessment) => [assessment.pool.address as string, assessment]))
    return {
      pools: sortPools(watchlist.flatMap(({ address }) => found.get(address) ?? []), sorting),
      missing: watchlist.filter(({ address }) => !found.has(address))
    }
  }, [data, sorting, watchlist])
  const isPending = remote.data === null && error === null
  return (
    <>
      <PullToRefresh isLoading={isLoading} onRefresh={reload} />
      <PageHead title="Watchlist" />
      {watchlist.length === 0
        ? <Notice>{say("Klik bintang di halaman pool untuk menyimpannya di sini.", "Star a pool on its page to save it here.")}</Notice>
        : null}
      {error === null || watchlist.length === 0 ? null : <Notice isFloating={data !== null} onRetry={reload}>{tell(error)}{data === null ? null : ` ${say("Yang tampil masih data terakhir.", "You're seeing the last loaded data.")}`}</Notice>}
      {pools.length === 0 && !(isPending && missing.length > 0) ? null : (
        <PoolTable pools={pools} now={data?.generatedAt ?? 0} skeletons={isPending ? missing.length : 0} selected={selected} sorting={sorting} onSort={cycle} onSelect={onSelect} />
      )}
      {isPending || missing.length === 0 ? null : (
        <ul className="missing-pools">{missing.map((entry) => <MissingRow key={entry.address} entry={entry} onOpen={() => onInspect(entry.address)} />)}</ul>
      )}
    </>
  )
})
