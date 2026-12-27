import type { PoolAssessment } from "../../domain/Assessment.ts"
import { percent, usd } from "../../report/format.ts"
import { words } from "../../domain/Words.ts"

export const HEAT_METRICS = {
  apr: { label: words("APR fee LP", "LP fee APR"), read: ({ pool }: PoolAssessment) => pool.tvl > 0 && pool.day.feeTvlPct >= 0 ? pool.day.feeTvlPct * 365 : null, format: percent },
  returns: { label: words("Hasil LP", "LP return"), read: ({ estimate }: PoolAssessment) => estimate?.netPct ?? null, format: percent },
  fee: { label: words("Fee/TVL 24 jam", "Fee/TVL 24h"), read: ({ pool }: PoolAssessment) => pool.tvl > 0 ? pool.day.feeTvlPct : null, format: percent },
  volume: { label: words("Volume 24 jam", "Volume 24h"), read: ({ pool }: PoolAssessment) => pool.day.volume, format: usd },
  tvl: { label: words("TVL", "TVL"), read: ({ pool }: PoolAssessment) => pool.tvl, format: usd },
  score: { label: words("Skor", "Score"), read: ({ score }: PoolAssessment) => score, format: (value: number) => value.toFixed(0) }
} as const

export type HeatMetric = keyof typeof HEAT_METRICS
export const HEAT_KEYS = Object.keys(HEAT_METRICS) as Array<HeatMetric>

/** Skala warna divergen dengan titik tengah netral. */
export const heatColor = (strength: number | null): string => {
  if (strength === null) return "#303337"
  const low = [150, 61, 75], middle = [48, 57, 67], high = [22, 123, 103]
  const [from, to, amount] = strength < .5 ? [low, middle, strength * 2] as const : [middle, high, (strength - .5) * 2] as const
  return `rgb(${from.map((channel, index) => Math.round(channel + (to[index]! - channel) * amount)).join(" ")})`
}

/** Warna mengikuti nilai relatif. Hasil LP memakai nol sebagai titik netral. */
export const rankHeatmap = (pools: ReadonlyArray<PoolAssessment>, metric: HeatMetric) => {
  const entries = pools.map((assessment) => {
    const value = HEAT_METRICS[metric].read(assessment)
    return { assessment, value: value !== null && Number.isFinite(value) ? value : null }
  }).toSorted((a, b) => a.value === null ? b.value === null ? 0 : 1 : b.value === null ? -1 : b.value - a.value)
  const values = entries.flatMap(({ value }) => value === null ? [] : [value])
  const transform = (value: number) => metric === "score" ? value : Math.sign(value) * Math.log1p(Math.abs(value))
  const scaled = [...new Set(values.map(transform))].toSorted((a, b) => a - b)
  const percentile = (p: number) => {
    const position = (scaled.length - 1) * p
    const lower = scaled[Math.floor(position)] ?? 0, upper = scaled[Math.ceil(position)] ?? lower
    return lower + (upper - lower) * (position - Math.floor(position))
  }
  const low = percentile(.1), middle = percentile(.5), high = percentile(.9)
  const extent = Math.max(Math.abs(low), Math.abs(high))
  const strength = (value: number) => {
    const v = transform(value)
    const result = metric === "returns" ? extent === 0 ? .5 : .5 + v / extent / 2
      : v < middle ? low === middle ? .5 : (v - low) / (middle - low) / 2
      : high === middle ? .5 : .5 + (v - middle) / (high - middle) / 2
    return Math.max(0, Math.min(1, result))
  }
  return entries.map((entry) => ({ ...entry, strength: entry.value === null ? null : strength(entry.value) }))
}
