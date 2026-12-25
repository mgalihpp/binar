import type { PoolAssessment } from "../../domain/Assessment.ts"
import { POOL_KINDS, type PoolKind } from "../../domain/Pool.ts"
import { kindLabel } from "../../report/summary.ts"
import { Sheet } from "./Sheet.tsx"
import { type Words, words } from "../../domain/Words.ts"
import { say, tell } from "../../report/language.ts"

interface Range {
  readonly label: Words
  readonly hint: Words
  readonly read: (assessment: PoolAssessment, now: number) => number
}

const HOUR_MS = 3_600_000

export const RANGES = {
  tvl: { label: words("TVL", "TVL"), hint: words("USD", "USD"), read: ({ pool }) => pool.tvl },
  volume: { label: words("Volume 24 jam", "Volume 24h"), hint: words("USD", "USD"), read: ({ pool }) => pool.day.volume },
  marketCap: { label: words("Market cap", "Market cap"), hint: words("USD", "USD"), read: ({ pool }) => pool.base.marketCap },
  feeTvl: { label: words("Fee/TVL 24 jam", "Fee/TVL 24h"), hint: words("%", "%"), read: ({ pool }) => pool.day.feeTvlPct },
  binStep: { label: words("Bin step / tick spacing", "Bin step / tick spacing"), hint: words("bps", "bps"), read: ({ pool }) => pool.step },
  baseFee: { label: words("Fee dasar", "Base fee"), hint: words("%", "%"), read: ({ pool }) => pool.baseFeePct },
  organic: { label: words("Skor organik", "Organic score"), hint: words("0 sampai 100", "0 to 100"), read: ({ pool }) => pool.base.organicScore },
  holders: { label: words("Holder", "Holders"), hint: words("wallet", "wallet"), read: ({ pool }) => pool.base.holders },
  tokenAge: { label: words("Umur token", "Token age"), hint: words("jam", "hours"), read: ({ pool }, now) => (now - pool.base.createdAt) / HOUR_MS },
  fromHigh: {
    label: words("Turun dari puncak 24 jam", "Down from 24h high"),
    hint: words("%", "%"),
    read: ({ pool }) => (pool.day.maxPrice > 0 ? (1 - pool.price / pool.day.maxPrice) * 100 : 0)
  }
} as const satisfies Record<string, Range>

type RangeKey = keyof typeof RANGES
const RANGE_KEYS = Object.keys(RANGES) as ReadonlyArray<RangeKey>

export interface Filters {
  /** Teks mentah dari input, supaya angka yang sedang diketik tidak berubah sendiri. */
  readonly ranges: Partial<Record<RangeKey, { readonly min: string; readonly max: string }>>
  readonly kind: "all" | PoolKind
  readonly quote: "all" | "SOL" | "USDC"
  readonly isBestPerToken: boolean
  readonly isVerifiedOnly: boolean
}

export const NO_FILTERS: Filters = { ranges: {}, kind: "all", quote: "all", isBestPerToken: false, isVerifiedOnly: false }

const STORAGE_KEY = "binar.filters"
export const loadFilters = (): Filters => {
  try {
    return { ...NO_FILTERS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") }
  } catch {
    return NO_FILTERS
  }
}
export const saveFilters = (filters: Filters): void => localStorage.setItem(STORAGE_KEY, JSON.stringify(filters))

const isWithin = (value: number, { max, min }: { min: string; max: string }): boolean =>
  (min === "" || value >= Number(min)) && (max === "" || value <= Number(max))

/** `pools` harus sudah terurut, karena pool terbaik per token adalah yang pertama muncul. */
export const applyFilters = (pools: ReadonlyArray<PoolAssessment>, filters: Filters, now: number): ReadonlyArray<PoolAssessment> => {
  const matching = pools.filter((assessment) =>
    (filters.kind === "all" || assessment.pool.kind === filters.kind) &&
    (filters.quote === "all" || assessment.pool.quote.symbol === filters.quote) &&
    (!filters.isVerifiedOnly || assessment.pool.base.isVerified) &&
    RANGE_KEYS.every((key) => {
      const range = filters.ranges[key]
      return range === undefined || isWithin(RANGES[key].read(assessment, now), range)
    })
  )
  if (!filters.isBestPerToken) return matching
  const seen = new Set<string>()
  return matching.filter(({ pool }) => !seen.has(pool.base.address) && seen.add(pool.base.address))
}

export const countFilters = ({ isBestPerToken, isVerifiedOnly, kind, quote, ranges }: Filters): number =>
  Object.values(ranges).filter(({ max, min }) => min !== "" || max !== "").length +
  Number(kind !== "all") + Number(quote !== "all") + Number(isBestPerToken) + Number(isVerifiedOnly)

interface FilterSheetProps {
  readonly filters: Filters
  readonly matchCount: number
  readonly onChange: (filters: Filters) => void
  readonly onClose: () => void
}

export const FilterSheet = ({ filters, matchCount, onChange, onClose }: FilterSheetProps) => {
  const setRange = (key: RangeKey, side: "min" | "max", value: string) =>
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
              {RANGE_KEYS.map((key) => {
                const label = tell(RANGES[key].label)
                const { max, min } = filters.ranges[key] ?? { min: "", max: "" }
                return (
                  <fieldset key={key}>
                    <legend>{label} <span className="muted">({tell(RANGES[key].hint)})</span></legend>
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
