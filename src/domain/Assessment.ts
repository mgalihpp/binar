import { type CriterionResult, evaluateCriteria, weightedScore } from "./Criteria.ts"
import { estimateLp, type LpEstimate } from "./LpEstimate.ts"
import type { MintFacts } from "./Mint.ts"
import type { Verification } from "./OnChain.ts"
import type { Pool } from "./Pool.ts"
import { mintRisks, poolRisks, type Risk } from "./Risk.ts"

export type Verdict = "layak" | "pantau" | "lewati" | "hindari"

export interface PoolAssessment {
  readonly pool: Pool
  readonly verdict: Verdict
  readonly score: number
  readonly criteria: ReadonlyArray<CriterionResult>
  readonly estimate: LpEstimate | null
  readonly risks: ReadonlyArray<Risk>
  readonly verification: Verification
}

const GOOD_SCORE = 65
const WATCH_SCORE = 50

interface VerdictInput {
  readonly score: number
  readonly risks: ReadonlyArray<Risk>
  readonly estimate: LpEstimate | null
  readonly isVerifiedOnChain: boolean
}

export const decideVerdict = ({ estimate, isVerifiedOnChain, risks, score }: VerdictInput): Verdict => {
  if (risks.some(({ severity }) => severity === "block")) return "hindari"
  if (score < WATCH_SCORE) return "lewati"
  const isProfitable = estimate !== null && estimate.netPct > 0
  const isHeld = risks.some(({ severity }) => severity === "hold")
  return score >= GOOD_SCORE && !isHeld && isProfitable && isVerifiedOnChain ? "layak" : "pantau"
}

export interface AssessInput {
  readonly pool: Pool
  /** Fakta mint yang perlu dinilai: base, dan quote bila bukan SOL/USDC/USDT. */
  readonly mints: ReadonlyArray<MintFacts>
  readonly verification: Verification
  readonly now: number
}

export const assessPool = ({ mints, now, pool, verification }: AssessInput): PoolAssessment => {
  const estimate = estimateLp(pool)
  const criteria = evaluateCriteria({ pool, estimate, now })
  const score = weightedScore(criteria)
  const tokens = [pool.base, pool.quote]
  const risks = [
    ...mints.flatMap((mint) => {
      const token = tokens.find(({ address }) => address === mint.address)
      return token === undefined ? [] : mintRisks(mint, token)
    }),
    ...poolRisks({ pool, estimate, now, verification })
  ]
  const verdict = decideVerdict({ score, risks, estimate, isVerifiedOnChain: verification.kind === "verified" })
  return { pool, verdict, score, criteria, estimate, risks, verification }
}

const VERDICT_ORDER: Record<Verdict, number> = { layak: 0, pantau: 1, lewati: 2, hindari: 3 }

export const compareAssessments = (a: PoolAssessment, b: PoolAssessment): number =>
  VERDICT_ORDER[a.verdict] - VERDICT_ORDER[b.verdict] || b.score - a.score
