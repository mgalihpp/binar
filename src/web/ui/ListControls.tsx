import type { ReactNode } from "react"
import type { Verdict } from "../../domain/Assessment.ts"
import type { Words } from "../../domain/Words.ts"
import { say, tell } from "../../report/language.ts"
import { verdictLabel, VERDICTS } from "../../report/summary.ts"
import { Choice, Menu } from "./Menu.tsx"
import { Icon } from "./parts.tsx"
import type { Direction } from "./poolSort.ts"

export type VerdictTab = "semua" | Verdict
export const VERDICT_TABS: ReadonlyArray<VerdictTab> = ["semua", "layak", "pantau", "lewati", "hindari"]
const tabLabel = (tab: VerdictTab): string => (tab === "semua" ? say("Semua", "All") : verdictLabel(tab))
const tabTone = (tab: VerdictTab): string => (tab === "semua" ? "all" : VERDICTS[tab].tone)

export const ARROWS = { asc: "ascending", desc: "descending" } as const satisfies Record<Direction, string>

interface ListControlsProps<K extends string> {
  readonly verdict: VerdictTab
  readonly countOf: (tab: VerdictTab) => ReactNode
  readonly onVerdict: (tab: VerdictTab) => void
  readonly sorts: Readonly<Record<K, { readonly label: Words }>>
  readonly sortKeys: ReadonlyArray<K>
  readonly sort: K
  readonly direction: Direction
  readonly onSort: (key: K) => void
  readonly filterCount: number
  readonly onFilter: () => void
}

/** Status, urutan, dan filter. Dipakai Screening dan Radar. */
export const ListControls = <K extends string>({ countOf, direction, filterCount, onFilter, onSort, onVerdict, sort, sortKeys, sorts, verdict }: ListControlsProps<K>) => (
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
      <Menu
        className="sort-menu"
        label={say("Urutkan", "Sort by")}
        options={sortKeys.map((key) => ({ key, content: <><span>{tell(sorts[key].label)}</span>{key === sort ? <Icon name={ARROWS[direction]} /> : <span />}</> }))}
        selected={sort}
        onChoose={onSort}
      >
        <Icon name={ARROWS[direction]} /><span className="name">{tell(sorts[sort].label)}</span>
      </Menu>
      <button type="button" className="round" aria-label="Filter" onClick={onFilter}>
        <Icon name="filter" />{filterCount > 0 ? <span className="count">{filterCount}</span> : null}
      </button>
    </div>
  </div>
)
