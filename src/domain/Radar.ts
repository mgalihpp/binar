import type { PoolAssessment } from "./Assessment.ts"
import type { Pool, PoolWindow, TokenInfo } from "./Pool.ts"

export type SignalKind = "volume-spike" | "lp-rush" | "new-pool"

export interface Signal {
  readonly kind: SignalKind
  /** Kali lipat dibanding rata-rata pool itu sendiri. Null untuk pool baru yang belum punya rata-rata. */
  readonly ratio: number | null
}

export interface RadarHit {
  readonly assessment: PoolAssessment
  /** Aktivitas 30 menit terakhir. */
  readonly pulse: PoolWindow
  readonly signals: ReadonlyArray<Signal>
}

export interface RadarResult {
  readonly generatedAt: number
  readonly scanned: number
  readonly hits: ReadonlyArray<RadarHit>
}

const HOUR_MS = 3_600_000
const PULSES_PER_HOUR = 2
const PULSES_PER_DAY = 48

/**
 * Ambang ini disetel terhadap 93 pool aktif pada 2026-12-25. Rasio selalu
 * dibandingkan dengan rata-rata pool itu sendiri, supaya SOL/USDC yang memang
 * selalu ramai tidak terus berbunyi.
 */
const SPIKE = { ratio: 3, volumeUsd: 5_000, traders: 15 }
const RUSH = { ratio: 3, positions: 5 }
const NEW_POOL = { ageHours: 2, volumeUsd: 5_000, positions: 10 }
/** Koin baru belum punya rata-rata yang adil, jadi yang dicek aktivitas 30 menitnya. */
const BUSY_NEW = { volumeUsd: 3_000, traders: 15 }
const NEW_TOKEN_MS = 7 * 24 * HOUR_MS

/** Urutan ini juga urutan tampilnya. */
export const TOKEN_GROUPS = ["new", "meme", "other", "major", "stock"] as const
export type TokenGroup = (typeof TOKEN_GROUPS)[number]

/** Saham token yang baru terbit tetap saham, jadi jenisnya diperiksa sebelum umurnya. */
export const tokenGroup = ({ createdAt, tags }: TokenInfo, now: number): TokenGroup => {
  if (tags.includes("major")) return "major"
  if (tags.includes("stocks")) return "stock"
  // createdAt 0 berarti umurnya tidak diketahui.
  if (createdAt > 0 && now - createdAt <= NEW_TOKEN_MS) return "new"
  return tags.includes("meme") ? "meme" : "other"
}

interface RadarInput {
  readonly assessment: PoolAssessment
  readonly pulse: PoolWindow
  readonly now: number
}

const classicSignals = (pool: Pool, pulse: PoolWindow, now: number): ReadonlyArray<Signal> => {
  const ageHours = (now - pool.createdAt) / HOUR_MS
  if (pool.createdAt > 0 && ageHours <= NEW_POOL.ageHours) {
    return pulse.volume >= NEW_POOL.volumeUsd && pulse.positionsCreated >= NEW_POOL.positions
      ? [{ kind: "new-pool", ratio: null }]
      : []
  }
  const pulses = Math.min(PULSES_PER_DAY, Math.max(1, ageHours * PULSES_PER_HOUR))
  const ratioOf = (current: number, dayTotal: number): number => current / Math.max(dayTotal / pulses, Number.EPSILON)
  const volumeRatio = ratioOf(pulse.volume, pool.day.volume)
  const positionRatio = ratioOf(pulse.positionsCreated, pool.day.positionsCreated)
  return [
    ...(volumeRatio >= SPIKE.ratio && pulse.volume >= SPIKE.volumeUsd && pulse.uniqueTraders >= SPIKE.traders
      ? [{ kind: "volume-spike", ratio: volumeRatio } as const]
      : []),
    ...(positionRatio >= RUSH.ratio && pulse.positionsCreated >= RUSH.positions
      ? [{ kind: "lp-rush", ratio: positionRatio } as const]
      : [])
  ]
}

export const detectSignals = ({ assessment: { pool }, now, pulse }: RadarInput): ReadonlyArray<Signal> => {
  const signals = classicSignals(pool, pulse, now)
  if (tokenGroup(pool.base, now) !== "new" || signals.some(({ kind }) => kind === "new-pool")) return signals
  return pulse.volume >= BUSY_NEW.volumeUsd && pulse.uniqueTraders >= BUSY_NEW.traders
    ? [{ kind: "new-pool", ratio: null }, ...signals]
    : signals
}

/** Volume dan LP yang naik bersamaan paling menarik, lalu skor pool-nya. */
export const compareHits = (a: RadarHit, b: RadarHit): number =>
  Number(a.assessment.verdict === "hindari") - Number(b.assessment.verdict === "hindari") ||
  b.signals.length - a.signals.length ||
  b.assessment.score - a.assessment.score

export interface HitGroup {
  readonly group: TokenGroup
  readonly hits: ReadonlyArray<RadarHit>
}

/** Grup kosong tetap ikut supaya kolom radar tidak berpindah, dan urutan pool di dalam grup tidak berubah. */
export const groupHits = ({ generatedAt, hits }: Pick<RadarResult, "generatedAt" | "hits">): ReadonlyArray<HitGroup> =>
  TOKEN_GROUPS.map((group) => ({ group, hits: hits.filter(({ assessment }) => tokenGroup(assessment.pool.base, generatedAt) === group) }))

const COOLDOWN_MS = 3 * HOUR_MS

export interface AlertRecord {
  readonly sentAt: number
  readonly kinds: ReadonlySet<SignalKind>
}

/** Pool yang sama baru dikabarkan lagi setelah jeda, atau bila muncul jenis sinyal baru. */
export const needsAlert = (hit: RadarHit, previous: AlertRecord | undefined, now: number): boolean =>
  hit.assessment.verdict !== "hindari" && (
    previous === undefined ||
    now - previous.sentAt >= COOLDOWN_MS ||
    hit.signals.some(({ kind }) => !previous.kinds.has(kind))
  )
