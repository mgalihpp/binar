import type { Pool } from "./Pool.ts"

/**
 * Hasil LP selama jendela 24 jam terakhir (atau sejak pool lahir), seandainya likuiditas disebar rata
 * di seluruh rentang harga 24 jam itu. Ini hitungan ke belakang, bukan ramalan.
 */
export interface LpEstimate {
  readonly feePct: number
  /** Perubahan nilai posisi dalam token quote, belum termasuk fee. */
  readonly valueChangePct: number
  /** Selisih terhadap hanya memegang kedua token. Selalu nol atau negatif. */
  readonly divergencePct: number
  readonly netPct: number
  readonly rangeLow: number
  readonly rangeHigh: number
}

const SAMPLES = 400

interface PriceMove {
  readonly start: number
  readonly end: number
  readonly low: number
  readonly high: number
}

/** Tiap bin menyimpan nilai awal 1 quote: di atas harga awal berisi base, di bawahnya berisi quote. */
export const simulateSpread = ({ end, high, low, start }: PriceMove): { value: number; hold: number } => {
  if (high <= low) return { value: 1, hold: 1 }
  const logLow = Math.log(low)
  const step = (Math.log(high) - logLow) / SAMPLES
  let value = 0
  let hold = 0
  for (let i = 0; i < SAMPLES; i++) {
    const binPrice = Math.exp(logLow + (i + 0.5) * step)
    const startsAsBase = binPrice > start
    const endsAsBase = binPrice > end
    hold += startsAsBase ? end / start : 1
    if (startsAsBase) value += endsAsBase ? end / start : binPrice / start
    else value += endsAsBase ? end / binPrice : 1
  }
  return { value: value / SAMPLES, hold: hold / SAMPLES }
}

export const estimateLp = (pool: Pool): LpEstimate | null => {
  const { day } = pool
  // Titik sebelum pool lahir bernilai 0, jadi pool muda dihitung sejak harga pertamanya.
  const start = day.priceTrend.find((price) => price > 0)
  const end = pool.price
  if (start === undefined || end <= 0 || day.minPrice <= 0) return null
  const low = Math.min(day.minPrice, start, end)
  const high = Math.max(day.maxPrice, start, end)
  const { hold, value } = simulateSpread({ start, end, low, high })
  // TVL yang baru saja terkuras membuat fee/TVL terlihat raksasa, jadi pakai TVL terbesar di jendela ini.
  const previousTvl = day.tvlChangePct > -100 ? pool.tvl / (1 + day.tvlChangePct / 100) : pool.tvl
  const tvl = Math.max(pool.tvl, previousTvl)
  const feePct = tvl > 0 ? (day.fee / tvl) * 100 : 0
  const valueChangePct = (value - 1) * 100
  return {
    feePct,
    valueChangePct,
    divergencePct: (value - hold) * 100,
    netPct: feePct + valueChangePct,
    rangeLow: low,
    rangeHigh: high
  }
}
