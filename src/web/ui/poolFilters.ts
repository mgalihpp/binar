import type { PoolAssessment } from "../../domain/Assessment.ts"
import type { PoolKind, PoolWindow } from "../../domain/Pool.ts"
import type { RadarHit } from "../../domain/Radar.ts"
import { type Words, words } from "../../domain/Words.ts"

interface Range {
  readonly label: Words
  readonly hint: Words
  /** `null` berarti datanya tidak ada; pool itu tidak lolos rentang yang diisi. */
  readonly read: (assessment: PoolAssessment, now: number) => number | null
}

const HOUR_MS = 3_600_000

const RANGES = {
  tvl: { label: words("TVL", "TVL"), hint: words("USD", "USD"), read: ({ pool }) => pool.tvl },
  volume: { label: words("Volume 24 jam", "Volume 24h"), hint: words("USD", "USD"), read: ({ pool }) => pool.day.volume },
  marketCap: { label: words("Market cap", "Market cap"), hint: words("USD", "USD"), read: ({ pool }) => pool.base.marketCap },
  feeTvl: { label: words("Fee/TVL 24 jam", "Fee/TVL 24h"), hint: words("%", "%"), read: ({ pool }) => pool.day.feeTvlPct },
  lpReturn: { label: words("Hasil LP", "LP return"), hint: words("%, maks 24 jam terakhir", "%, up to last 24h"), read: ({ estimate }) => estimate?.netPct ?? null },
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
export const RANGE_KEYS = Object.keys(RANGES) as ReadonlyArray<RangeKey>

/** Aktivitas 30 menit terakhir. Hanya Radar yang punya datanya. */
const PULSE_RANGES = {
  pulseVolume: { label: words("Volume 30 menit", "Volume 30m"), hint: words("USD", "USD"), read: ({ volume }) => volume },
  pulseFee: { label: words("Fee 30 menit", "Fees 30m"), hint: words("USD", "USD"), read: ({ fee }) => fee },
  pulseFeeTvl: { label: words("Fee/TVL 30 menit", "Fee/TVL 30m"), hint: words("%", "%"), read: ({ feeTvlPct }) => feeTvlPct },
  pulsePositions: { label: words("LP baru 30 menit", "New LPs 30m"), hint: words("posisi", "positions"), read: ({ positionsCreated }) => positionsCreated },
  pulseTraders: { label: words("Trader 30 menit", "Traders 30m"), hint: words("wallet", "wallets"), read: ({ uniqueTraders }) => uniqueTraders }
} as const satisfies Record<string, Pick<Range, "label" | "hint"> & { readonly read: (pulse: PoolWindow) => number }>

type PulseKey = keyof typeof PULSE_RANGES
export const PULSE_KEYS = Object.keys(PULSE_RANGES) as ReadonlyArray<PulseKey>
export const LABELS = { ...RANGES, ...PULSE_RANGES }
export type AnyRangeKey = RangeKey | PulseKey

/** Nilai yang sama dengan yang dipakai oleh filter, termasuk data 30 menit di Radar. */
export const filterMetric = (key: AnyRangeKey, assessment: PoolAssessment, now: number, pulse?: PoolWindow): number | null =>
  key in RANGES ? RANGES[key as RangeKey].read(assessment, now) : pulse === undefined ? null : PULSE_RANGES[key as PulseKey].read(pulse)

export const activeRangeKeys = (filters: Filters, hasPulse: boolean): ReadonlyArray<AnyRangeKey> =>
  [...(hasPulse ? PULSE_KEYS : []), ...RANGE_KEYS].filter((key) => {
    const range = filters.ranges[key]
    return range !== undefined && (range.min !== "" || range.max !== "")
  })

export interface Filters {
  /** Teks mentah dari input, supaya angka yang sedang diketik tidak berubah sendiri. */
  readonly ranges: Partial<Record<AnyRangeKey, { readonly min: string; readonly max: string }>>
  readonly kind: "all" | PoolKind
  readonly quote: "all" | "SOL" | "USDC"
  readonly isBestPerToken: boolean
  readonly isVerifiedOnly: boolean
}

export const NO_FILTERS: Filters = { ranges: {}, kind: "all", quote: "all", isBestPerToken: false, isVerifiedOnly: false }

const DEFAULT_SERVER_TVL = 1_000
const DEFAULT_SERVER_VOLUME = 3_000

const parseMin = (raw: string | undefined): number | null => {
  if (raw === undefined || raw.trim() === "") return null
  const value = Number(raw)
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : null
}

/**
 * URL `/api/screen` mengikuti batas `tvl.min` / `volume.min` pengguna supaya pool kecil
 * ikut terambil dari Meteora. Tanpa batas khusus, URL tetap polos agar memakai cache bawaan.
 */
export const screenApiUrl = ({ ranges }: Filters): string => {
  const tvlMin = parseMin(ranges.tvl?.min)
  const volumeMin = parseMin(ranges.volume?.min)
  const minTvl = tvlMin ?? DEFAULT_SERVER_TVL
  const minVolume = volumeMin ?? (minTvl < DEFAULT_SERVER_TVL ? 0 : DEFAULT_SERVER_VOLUME)
  if (minTvl === DEFAULT_SERVER_TVL && minVolume === DEFAULT_SERVER_VOLUME) return "/api/screen"
  return `/api/screen?${new URLSearchParams({ minTvl: String(minTvl), minVolume: String(minVolume) })}`
}

/** Screening dan Radar menyimpan filternya masing-masing. */
export type FilterStore = "tideonix.filters" | "tideonix.radarFilters"
export const loadFilters = (store: FilterStore): Filters => {
  try {
    return { ...NO_FILTERS, ...JSON.parse(localStorage.getItem(store) ?? "{}") }
  } catch {
    return NO_FILTERS
  }
}
export const saveFilters = (store: FilterStore, filters: Filters): void => localStorage.setItem(store, JSON.stringify(filters))

const isWithin = (value: number | null, { max, min }: { min: string; max: string }): boolean =>
  (min === "" || (value !== null && value >= Number(min))) && (max === "" || (value !== null && value <= Number(max)))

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

/** `hits` harus sudah terurut, dengan alasan yang sama. */
export const applyRadarFilters = (hits: ReadonlyArray<RadarHit>, filters: Filters, now: number): ReadonlyArray<RadarHit> => {
  const busy = hits.filter(({ pulse }) =>
    PULSE_KEYS.every((key) => {
      const range = filters.ranges[key]
      return range === undefined || isWithin(PULSE_RANGES[key].read(pulse), range)
    })
  )
  const matching = new Set(applyFilters(busy.map(({ assessment }) => assessment), filters, now))
  return busy.filter(({ assessment }) => matching.has(assessment))
}

export const countFilters = ({ isBestPerToken, isVerifiedOnly, kind, quote, ranges }: Filters): number =>
  Object.values(ranges).filter(({ max, min }) => min !== "" || max !== "").length +
  Number(kind !== "all") + Number(quote !== "all") + Number(isBestPerToken) + Number(isVerifiedOnly)
