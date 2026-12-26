import { POOL_KINDS } from "../../domain/Pool.ts"
import { kindLabel } from "../../report/summary.ts"
import { type AnyRangeKey, type Filters, LABELS, NO_FILTERS, PULSE_KEYS, RANGE_KEYS } from "./poolFilters.ts"
import { Sheet } from "./Sheet.tsx"
import { say, tell } from "../../report/language.ts"

interface FilterSheetProps {
  readonly filters: Filters
  readonly matchCount: number
  /** Ikut menampilkan rentang 30 menit terakhir. */
  readonly hasPulse?: boolean
  readonly onChange: (filters: Filters) => void
  readonly onClose: () => void
}

export const FilterSheet = ({ filters, hasPulse = false, matchCount, onChange, onClose }: FilterSheetProps) => {
  const setRange = (key: AnyRangeKey, side: "min" | "max", value: string) =>
    onChange({ ...filters, ranges: { ...filters.ranges, [key]: { min: "", max: "", ...filters.ranges[key], [side]: value } } })

  return (
    <Sheet title="Filter" onClose={onClose}>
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
                const label = tell(LABELS[key].label)
                const { max, min } = filters.ranges[key] ?? { min: "", max: "" }
                return (
                  <fieldset key={key}>
                    <legend>{label} <span className="muted">({tell(LABELS[key].hint)})</span></legend>
                    <input type="number" inputMode="decimal" step="any" placeholder="Min" aria-label={`${label} ${say("minimal", "minimum")}`} value={min} onChange={(event) => setRange(key, "min", event.target.value)} />
                    <input type="number" inputMode="decimal" step="any" placeholder={say("Maks", "Max")} aria-label={`${label} ${say("maksimal", "maximum")}`} value={max} onChange={(event) => setRange(key, "max", event.target.value)} />
                  </fieldset>
                )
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
