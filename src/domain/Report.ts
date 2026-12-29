import type { Address } from "@solana/addresses"
import type { PoolAssessment } from "./Assessment.ts"
import type { MintFacts } from "./Mint.ts"
import type { BinLiquidity, Section } from "./OnChain.ts"
import type { TokenInfo } from "./Pool.ts"
import type { Risk } from "./Risk.ts"
import type { HolderReport, LabelReport, LpReport } from "./Wallet.ts"

export interface ScreenFilter {
  readonly minTvl: number
  readonly minVolume: number
}

export interface ScreenResult {
  readonly generatedAt: number
  readonly filter: ScreenFilter
  readonly scanned: number
  /** Jumlah pool yang lolos filter di Meteora. Lebih besar dari `scanned` bila hasil terpotong. */
  readonly matched: number
  readonly pools: ReadonlyArray<PoolAssessment>
}

/** Pool yang diminta lewat alamatnya. Yang tidak dikenal Meteora tidak ikut. */
export interface PoolsResult {
  readonly generatedAt: number
  readonly pools: ReadonlyArray<PoolAssessment>
}

export interface TokenReport {
  readonly generatedAt: number
  readonly mint: Address
  readonly token: TokenInfo | null
  readonly facts: MintFacts
  readonly mintRisks: ReadonlyArray<Risk>
  readonly poolCount: number
  readonly pools: ReadonlyArray<PoolAssessment>
  /** Pool yang diminta, atau yang terbaik bila yang diminta tokennya. Verdict, bin, dan LP mengikuti pool ini. */
  readonly focus: PoolAssessment | null
  readonly bins: Section<BinLiquidity>
  readonly lps: Section<LpReport>
  readonly holders: Section<HolderReport>
  readonly labels: Section<LabelReport>
}

export type TokenSummary = Omit<TokenReport, "bins" | "lps" | "holders" | "labels">

export interface TokenHoldersPart {
  readonly mint: Address
  readonly holders: Section<HolderReport>
  readonly labels: Section<LabelReport>
}

export interface TokenBinsPart {
  readonly pool: Address | null
  readonly bins: Section<BinLiquidity>
}

export interface TokenLpsPart {
  readonly pool: Address | null
  readonly lps: Section<LpReport>
}
