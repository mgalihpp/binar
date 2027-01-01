import type { Address } from "@solana/addresses"

export const TIMEFRAMES = ["1m", "5m", "30m", "1h", "2h", "4h", "12h", "24h"] as const
export type Timeframe = (typeof TIMEFRAMES)[number]

export interface TokenWarning {
  readonly type: string
  readonly message: string
  readonly severity: string
}

export interface TokenInfo {
  readonly address: Address
  readonly symbol: string
  readonly name: string
  readonly icon: string
  readonly decimals: number
  /** Pengali tampilan Token-2022 (`scaledUiAmount`), dipakai saham token setelah stock split. */
  readonly uiMultiplier: number
  readonly isVerified: boolean
  readonly holders: number
  readonly priceUsd: number
  readonly marketCap: number
  readonly fdv: number
  readonly totalSupply: number
  readonly createdAt: number
  readonly organicScore: number
  readonly topHoldersPct: number
  readonly devBalancePct: number
  readonly tags: ReadonlyArray<string>
  readonly warnings: ReadonlyArray<TokenWarning>
}

/** Aktivitas pool dalam satu jendela waktu. Persentase memakai skala 0-100. */
export interface PoolWindow {
  readonly timeframe: Timeframe
  readonly volume: number
  readonly volumeChangePct: number
  readonly fee: number
  readonly feeChangePct: number
  readonly feeTvlPct: number
  readonly feeActiveTvlPct: number
  readonly volumeTvlPct: number
  readonly volumeActiveTvlPct: number
  readonly tvlChangePct: number
  readonly swapCount: number
  readonly uniqueTraders: number
  readonly uniqueLps: number
  readonly positionsCreated: number
  readonly netDeposits: number
  readonly deposits: number
  readonly withdrawals: number
  readonly holdersChangePct: number
  readonly marketCapChangePct: number
  readonly volatility: number
  readonly correlation: number
  readonly minPrice: number
  readonly maxPrice: number
  /** Dari yang terlama ke yang terbaru. */
  readonly priceTrend: ReadonlyArray<number>
}

/** Fee dan volume per jendela waktu, untuk melihat apakah pool masih ramai sekarang. */
export interface PaceWindow {
  readonly timeframe: Timeframe
  readonly hours: number
  readonly fee: number
  readonly volume: number
  readonly feeTvlPct: number
}

/** Memakai nama dari API Meteora. DLMM menaruh likuiditas di bin, DLMM Pro di rentang tick. */
export const POOL_KINDS = ["dlmm", "dlmm_pro"] as const
export type PoolKind = (typeof POOL_KINDS)[number]

/** Semua harga di `Pool` dinyatakan sebagai jumlah `quote` per satu `base`. */
export interface Pool {
  readonly address: Address
  readonly kind: PoolKind
  readonly name: string
  readonly base: TokenInfo
  readonly quote: TokenInfo
  readonly baseIsX: boolean
  /** Bin step atau tick spacing. Keduanya jarak harga dalam bps. */
  readonly step: number
  readonly baseFeePct: number
  readonly variableFeePct: number
  readonly createdAt: number
  readonly isBlacklisted: boolean
  readonly hasFarm: boolean
  readonly price: number
  readonly tvl: number
  readonly activeTvl: number
  readonly totalLps: number
  readonly openPositions: number
  readonly activePositions: number
  readonly activePositionsPct: number
  readonly permanentLockPct: number
  readonly vestingLockPct: number
  readonly day: PoolWindow
  /** Kosong bila Meteora tidak mengembalikan rinciannya. */
  readonly pace: ReadonlyArray<PaceWindow>
}

export const SOL_MINT = "So11111111111111111111111111111111111111112"

const QUOTE_PRIORITY: ReadonlyArray<string> = [
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  SOL_MINT
]

export const isCommonQuote = (mint: string): boolean => QUOTE_PRIORITY.includes(mint)

const quoteRank = (mint: string): number => {
  const rank = QUOTE_PRIORITY.indexOf(mint)
  return rank === -1 ? QUOTE_PRIORITY.length : rank
}

/** Token X adalah base kecuali X justru mata uang pembanding yang lebih umum daripada Y. */
export const isBaseTokenX = (mintX: string, mintY: string): boolean => quoteRank(mintX) >= quoteRank(mintY)

/**
 * Aliran likuiditas bersih 24 jam. Penarikan dihitung dari likuiditas sebelum ditarik,
 * jadi paling rendah -100%.
 */
export const netFlowPct = ({ day, tvl }: Pool): number => {
  const before = tvl + Math.max(0, -day.netDeposits)
  return before > 0 ? (day.netDeposits / before) * 100 : 0
}
