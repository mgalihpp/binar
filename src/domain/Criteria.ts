import type { LpEstimate } from "./LpEstimate.ts"
import type { Pool } from "./Pool.ts"
import { type Words, words } from "./Words.ts"
import { netFlowPct } from "./Pool.ts"

export type CriterionGroup = "yield" | "activity" | "liquidity" | "price" | "token"
export type Unit = "percent" | "usd" | "count" | "ratio" | "score" | "hours"

export interface CriterionInput {
  readonly pool: Pool
  readonly estimate: LpEstimate | null
  readonly now: number
}

export interface CriterionResult {
  readonly id: string
  readonly group: CriterionGroup
  readonly label: Words
  readonly unit: Unit
  readonly weight: number
  readonly value: number
  /** 0 sampai 1. */
  readonly score: number
}

type RampPoint = readonly [value: number, score: number]

/** Interpolasi linear antartitik. Di luar titik ujung, skor mengikuti titik ujung. */
export const ramp = (points: readonly [RampPoint, ...Array<RampPoint>], value: number): number => {
  let previous = points[0]
  if (value <= previous[0]) return previous[1]
  for (const point of points) {
    if (value <= point[0]) {
      const progress = (value - previous[0]) / (point[0] - previous[0] || 1)
      return previous[1] + progress * (point[1] - previous[1])
    }
    previous = point
  }
  return previous[1]
}

interface Criterion {
  readonly id: string
  readonly group: CriterionGroup
  readonly label: Words
  readonly unit: Unit
  readonly weight: number
  readonly curve: readonly [RampPoint, ...Array<RampPoint>]
  /** Null berarti datanya tidak ada, sehingga kriteria ini tidak ikut dinilai. */
  readonly read: (input: CriterionInput) => number | null
}

const DAY_MS = 86_400_000
const hoursSince = (timestamp: number, now: number): number => Math.max(0, now - timestamp) / 3_600_000

/** API mengisi 0 pada `*_change_pct` bila pool belum punya jendela pembanding. */
const comparable = ({ now, pool }: CriterionInput, value: number): number | null =>
  now - pool.createdAt >= 2 * DAY_MS ? value : null

const priceChangePct = (pool: Pool): number | null => {
  const start = pool.day.priceTrend.find((price) => price > 0)
  return start === undefined ? null : (pool.price / start - 1) * 100
}

/**
 * Titik kurva dikalibrasi dari sebaran 224 pool DLMM dengan TVL >= $5k dan
 * volume >= $10k pada 2026-12-25: persentil 10, 50, dan 90.
 */
const CRITERIA: ReadonlyArray<Criterion> = [
  {
    id: "net-lp",
    group: "yield",
    label: words("Hasil bersih LP 24 jam", "Net LP return 24h"),
    unit: "percent",
    weight: 13,
    curve: [[-5, 0], [0, 0.35], [1, 0.75], [4, 1]],
    read: ({ estimate }) => estimate?.netPct ?? null
  },
  {
    id: "fee-tvl",
    group: "yield",
    label: words("Fee / TVL", "Fee / TVL"),
    unit: "percent",
    weight: 11,
    curve: [[0.02, 0], [0.25, 0.4], [1, 0.8], [3, 1]],
    read: ({ estimate, pool }) => estimate?.feePct ?? pool.day.feeTvlPct
  },
  {
    id: "fee-active-tvl",
    group: "yield",
    label: words("Fee / TVL aktif", "Fee / active TVL"),
    unit: "percent",
    weight: 6,
    curve: [[0.02, 0], [0.3, 0.4], [1, 0.75], [3, 1]],
    read: ({ pool }) => pool.day.feeActiveTvlPct
  },
  {
    id: "fee-momentum",
    group: "yield",
    label: words("Laju fee 1 jam vs rata-rata 24 jam", "1h fee pace vs 24h average"),
    unit: "ratio",
    weight: 5,
    curve: [[0.1, 0], [0.5, 0.4], [1, 0.75], [2, 1]],
    read: ({ now, pool }) => {
      const lastHour = pool.pace.find(({ timeframe }) => timeframe === "1h")
      const lastDay = pool.pace.find(({ timeframe }) => timeframe === "24h")
      if (lastHour === undefined || lastDay === undefined || lastDay.fee <= 0) return null
      const activeHours = Math.min(24, Math.max(1, hoursSince(pool.createdAt, now)))
      return (lastHour.fee * activeHours) / lastDay.fee
    }
  },
  {
    id: "traders",
    group: "activity",
    label: words("Trader unik", "Unique traders"),
    unit: "count",
    weight: 7,
    curve: [[40, 0], [180, 0.5], [800, 1]],
    read: ({ pool }) => pool.day.uniqueTraders
  },
  {
    id: "swaps",
    group: "activity",
    label: words("Jumlah swap", "Swaps"),
    unit: "count",
    weight: 4,
    curve: [[120, 0], [860, 0.5], [7000, 1]],
    read: ({ pool }) => pool.day.swapCount
  },
  {
    id: "volume-tvl",
    group: "activity",
    label: words("Volume / TVL", "Volume / TVL"),
    unit: "percent",
    weight: 4,
    curve: [[10, 0], [130, 0.5], [700, 1]],
    read: ({ pool }) => pool.day.volumeTvlPct
  },
  {
    id: "volume-change",
    group: "activity",
    label: words("Perubahan volume", "Volume change"),
    unit: "percent",
    weight: 2,
    curve: [[-70, 0], [0, 0.6], [100, 1]],
    read: (input) => comparable(input, input.pool.day.volumeChangePct)
  },
  {
    id: "holders-change",
    group: "activity",
    label: words("Perubahan holder", "Holder change"),
    unit: "percent",
    weight: 3,
    curve: [[-3, 0], [0, 0.5], [5, 1]],
    read: (input) => comparable(input, input.pool.day.holdersChangePct)
  },
  {
    id: "active-tvl",
    group: "liquidity",
    label: words("TVL aktif", "Active TVL"),
    unit: "usd",
    weight: 6,
    curve: [[5_000, 0], [60_000, 0.6], [400_000, 1]],
    read: ({ pool }) => pool.activeTvl
  },
  {
    id: "active-positions",
    group: "liquidity",
    label: words("Posisi yang masih dalam rentang", "Positions still in range"),
    unit: "percent",
    weight: 4,
    curve: [[10, 0], [50, 0.6], [90, 1]],
    read: ({ pool }) => (pool.openPositions > 0 ? pool.activePositionsPct : null)
  },
  {
    id: "net-deposits",
    group: "liquidity",
    label: words("Aliran likuiditas bersih 24 jam", "Net liquidity flow 24h"),
    unit: "percent",
    weight: 3,
    curve: [[-37.5, 0], [0, 0.6], [25, 1]],
    read: ({ pool }) => (pool.tvl > 0 ? netFlowPct(pool) : null)
  },
  {
    id: "unique-lps",
    group: "liquidity",
    label: words("LP unik", "Unique LPs"),
    unit: "count",
    weight: 2,
    curve: [[0, 0], [12, 0.5], [90, 1]],
    read: ({ pool }) => pool.day.uniqueLps
  },
  {
    id: "volatility",
    group: "price",
    label: words("Volatilitas", "Volatility"),
    unit: "score",
    weight: 6,
    curve: [[0, 0.3], [0.3, 0.7], [1, 1], [2.4, 0.5], [5, 0]],
    read: ({ pool }) => pool.day.volatility
  },
  {
    id: "price-change",
    group: "price",
    label: words("Perubahan harga 24 jam", "24h price change"),
    unit: "percent",
    weight: 5,
    curve: [[-40, 0], [-10, 0.5], [0, 0.9], [10, 1], [60, 0.6], [200, 0.1]],
    read: ({ pool }) => priceChangePct(pool)
  },
  {
    id: "drawdown",
    group: "price",
    label: words("Jarak dari harga tertinggi 24 jam", "Distance from 24h high"),
    unit: "percent",
    weight: 4,
    curve: [[-60, 0], [-20, 0.6], [-5, 1]],
    read: ({ pool }) => (pool.day.maxPrice > 0 ? Math.min(0, pool.price / pool.day.maxPrice - 1) * 100 : null)
  },
  {
    id: "organic-score",
    group: "token",
    label: words("Skor organik", "Organic score"),
    unit: "score",
    weight: 5,
    curve: [[30, 0], [60, 0.5], [90, 1]],
    read: ({ pool }) => pool.base.organicScore
  },
  {
    id: "top-holders",
    group: "token",
    label: words("Porsi holder teratas", "Top holders' share"),
    unit: "percent",
    weight: 4,
    curve: [[15, 1], [30, 0.7], [50, 0.3], [70, 0]],
    read: ({ pool }) => pool.base.topHoldersPct
  },
  {
    id: "dev-balance",
    group: "token",
    label: words("Porsi dev", "Dev share"),
    unit: "percent",
    weight: 2,
    curve: [[0, 1], [2, 0.6], [10, 0]],
    read: ({ pool }) => pool.base.devBalancePct
  },
  {
    id: "holders",
    group: "token",
    label: words("Jumlah holder", "Holders"),
    unit: "count",
    weight: 2,
    curve: [[500, 0], [3_000, 0.5], [20_000, 1]],
    read: ({ pool }) => pool.base.holders
  },
  {
    id: "token-age",
    group: "token",
    label: words("Umur token", "Token age"),
    unit: "hours",
    weight: 2,
    curve: [[6, 0], [72, 0.5], [720, 1]],
    read: ({ now, pool }) => (pool.base.createdAt > 0 ? hoursSince(pool.base.createdAt, now) : null)
  }
]

export const evaluateCriteria = (input: CriterionInput): ReadonlyArray<CriterionResult> =>
  CRITERIA.flatMap(({ curve, group, id, label, read, unit, weight }) => {
    const value = read(input)
    return value === null || !Number.isFinite(value)
      ? []
      : [{ id, group, label, unit, weight, value, score: ramp(curve, value) }]
  })

/** Rata-rata berbobot dalam skala 0-100. */
export const weightedScore = (results: ReadonlyArray<CriterionResult>): number => {
  const totalWeight = results.reduce((sum, { weight }) => sum + weight, 0)
  if (totalWeight === 0) return 0
  return (results.reduce((sum, { score, weight }) => sum + score * weight, 0) / totalWeight) * 100
}
