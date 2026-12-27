import type { ReactNode } from "react"
import type { Verdict } from "../../domain/Assessment.ts"
import type { Words } from "../../domain/Words.ts"
import { say, tell } from "../../report/language.ts"
import { verdictLabel, VERDICTS } from "../../report/summary.ts"
import { Choice, Menu } from "./Menu.tsx"
import { Icon } from "./parts.tsx"
import type { Direction, Sorting } from "./poolSort.ts"

export type VerdictTab = "semua" | Verdict
export const VERDICT_TABS: ReadonlyArray<VerdictTab> = ["semua", "layak", "pantau", "lewati", "hindari"]
const tabLabel = (tab: VerdictTab): string => (tab === "semua" ? say("Semua", "All") : verdictLabel(tab))
const tabTone = (tab: VerdictTab): string => (tab === "semua" ? "all" : VERDICTS[tab].tone)

export const ARROWS = { asc: "ascending", desc: "descending" } as const satisfies Record<Direction, string>

interface ListControlsProps<K extends string> {
  readonly viewControl?: ReactNode
  readonly verdict: VerdictTab
  readonly countOf: (tab: VerdictTab) => ReactNode
  readonly onVerdict: (tab: VerdictTab) => void
  readonly sorts: Readonly<Record<K, { readonly label: Words }>>
  readonly sortKeys: ReadonlyArray<K>
  readonly sorting: Sorting<K>
  /** Nama urutan bawaan, yang berlaku selama belum ada kriteria dipilih. */
  readonly defaultSort: Words
  readonly onSort: (key: K) => void
  readonly onFlipSort: (key: K) => void
  readonly onResetSort: () => void
  readonly filterCount: number
  readonly onFilter: () => void
}

/** Status, urutan, dan filter. Dipakai Screening dan Radar. */
export const ListControls = <K extends string>({ countOf, defaultSort, filterCount, onFilter, onFlipSort, onResetSort, onSort, onVerdict, sorting, sortKeys, sorts, verdict, viewControl }: ListControlsProps<K>) => {
  const chosen = sortKeys.filter((key) => sorting[key] !== undefined)
  const [only] = chosen
  const sortLabel = only === undefined ? tell(defaultSort) : chosen.length === 1 ? tell(sorts[only].label) : say(`${chosen.length} kriteria`, `${chosen.length} criteria`)
  const flipButton = (key: K, direction: Direction) => (
    <button
      type="button"
      className="flip"
      aria-label={`${tell(sorts[key].label)}: ${direction === "desc" ? say("terbesar dulu, balik arah", "highest first, reverse") : say("terkecil dulu, balik arah", "lowest first, reverse")}`}
      onClick={() => onFlipSort(key)}
    >
      <Icon name={ARROWS[direction]} />
    </button>
  )
  return (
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
          onChoose={onVerdict}
        >
          <i className={`dot ${tabTone(verdict)}`} /><span className="name">{tabLabel(verdict)}</span>
        </Menu>
        <Menu<K | "default">
          className="sort-menu"
          label={say("Urutkan", "Sort by")}
          hint={say("Bisa pilih lebih dari satu. Yang bagus di semuanya naik ke atas.", "Pick more than one. Pools strong in all of them rise to the top.")}
          options={[
            { key: "default", content: <Choice isActive={only === undefined}><span>{tell(defaultSort)}</span></Choice> },
            ...sortKeys.map((key) => {
              const direction = sorting[key]
              return {
                key,
                content: <><i className="tick">{direction === undefined ? null : <Icon name="check" />}</i><span>{tell(sorts[key].label)}</span></>,
                aside: direction === undefined ? null : flipButton(key, direction)
              }
            })
          ]}
          selected={only === undefined ? ["default"] : chosen}
          onChoose={(key) => (key === "default" ? onResetSort() : onSort(key))}
        >
          <Icon name={ARROWS[(chosen.length === 1 && only !== undefined ? sorting[only] : undefined) ?? "desc"]} /><span className="name">{sortLabel}</span>
        </Menu>
        <button type="button" className="round" aria-label="Filter" onClick={onFilter}>
          <Icon name="filter" />{filterCount > 0 ? <span className="count">{filterCount}</span> : null}
        </button>
        {viewControl}
      </div>
    </div>
  )
}
