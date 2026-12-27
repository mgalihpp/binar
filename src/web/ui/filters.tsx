import { POOL_KINDS } from "../../domain/Pool.ts"
import { kindLabel } from "../../report/summary.ts"
import { type AnyRangeKey, type Filters, LABELS, NO_FILTERS, PULSE_KEYS, RANGE_KEYS } from "./poolFilters.ts"
import { Sheet } from "./Sheet.tsx"
import { say, tell } from "../../report/language.ts"
import { useState } from "react"
import { Icon } from "./parts.tsx"

interface FilterSheetProps {
  readonly filters: Filters
  readonly matchCount: number
  /** Ikut menampilkan rentang 30 menit terakhir. */
  readonly hasPulse?: boolean
  readonly onChange: (filters: Filters) => void
  readonly onClose: () => void
}

const RangeOption = ({ rangeKey, min, max, onChange }: { rangeKey: AnyRangeKey; min: string; max: string; onChange: (side: "min" | "max", value: string) => void }) => {
  const [open, setOpen] = useState(min !== "" || max !== "")
  const label = tell(LABELS[rangeKey].label)
  const hint = tell(LABELS[rangeKey].hint)
  return <div className="range-option" data-open={open}>
    <button type="button" className="range-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span>{label}<small>{min !== "" || max !== "" ? `${min || "−∞"} – ${max || "∞"} ${hint}` : hint}</small></span><Icon name="down" />
    </button>
    {open ? <fieldset className="range-inputs" aria-label={label}>
      <input type="number" inputMode="decimal" step="any" placeholder="Min" aria-label={`${label} ${say("minimal", "minimum")}`} value={min} onChange={(event) => onChange("min", event.target.value)} />
      <input type="number" inputMode="decimal" step="any" placeholder={say("Maks", "Max")} aria-label={`${label} ${say("maksimal", "maximum")}`} value={max} onChange={(event) => onChange("max", event.target.value)} />
    </fieldset> : null}
  </div>
}

export const FilterSheet = ({ filters, hasPulse = false, matchCount, onChange, onClose }: FilterSheetProps) => {
  const setRange = (key: AnyRangeKey, side: "min" | "max", value: string) =>
    onChange({ ...filters, ranges: { ...filters.ranges, [key]: { min: "", max: "", ...filters.ranges[key], [side]: value } } })

  return (
    <Sheet title="Filter" className="filter-sheet" onClose={onClose}>
      {(close) => (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            close()
          }}
        >
          <div className="sheet-body">
            <fieldset className="segments">
              <legend>{say("Jenis pool", "Pool type")}</legend>
              {(["all", ...POOL_KINDS] as const).map((kind) => (
                <button key={kind} type="button" aria-pressed={filters.kind === kind} onClick={() => onChange({ ...filters, kind })}>
                  {kind === "all" ? say("Semua", "All") : kindLabel({ kind })}
                </button>
              ))}
            </fieldset>
            <fieldset className="segments">
              <legend>{say("Token pasangan", "Quote token")}</legend>
              {(["all", "SOL", "USDC"] as const).map((quote) => (
                <button key={quote} type="button" aria-pressed={filters.quote === quote} onClick={() => onChange({ ...filters, quote })}>
                  {quote === "all" ? say("Semua", "All") : quote}
                </button>
              ))}
            </fieldset>
            <label className="switch">
              <span>{say("Satu pool terbaik per token", "Best pool per token only")}</span>
              <input type="checkbox" role="switch" checked={filters.isBestPerToken} onChange={(event) => onChange({ ...filters, isBestPerToken: event.target.checked })} />
            </label>
            <label className="switch">
              <span>{say("Hanya token terverifikasi", "Verified tokens only")}</span>
              <input type="checkbox" role="switch" checked={filters.isVerifiedOnly} onChange={(event) => onChange({ ...filters, isVerifiedOnly: event.target.checked })} />
            </label>
            <div className="ranges">
              {[...(hasPulse ? PULSE_KEYS : []), ...RANGE_KEYS].map((key) => {
                const { max, min } = filters.ranges[key] ?? { min: "", max: "" }
                return <RangeOption key={key} rangeKey={key} min={min} max={max} onChange={(side, value) => setRange(key, side, value)} />
              })}
            </div>
          </div>
          <footer>
            <button type="button" className="button" onClick={() => onChange(NO_FILTERS)}>Reset</button>
            <button type="submit" className="button primary">{say(`Tampilkan ${matchCount} pool`, `Show ${matchCount} pools`)}</button>
          </footer>
        </form>
      )}
    </Sheet>
  )
}
