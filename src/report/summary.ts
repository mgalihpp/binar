import type { PoolAssessment, Verdict } from "../domain/Assessment.ts"
import type { CriterionGroup, CriterionResult } from "../domain/Criteria.ts"
import type { Verification } from "../domain/OnChain.ts"
import type { Pool } from "../domain/Pool.ts"
import type { Risk } from "../domain/Risk.ts"
import type { TokenReport } from "../domain/Report.ts"
import type { Tone } from "./Document.ts"
import { percent, signedPercent, withUnit } from "./format.ts"
import { type Words, words } from "../domain/Words.ts"
import { say, tell } from "./language.ts"

interface VerdictText {
  readonly icon: string
  readonly label: Words
  readonly tone: Tone
  readonly meaning: Words
}

export const VERDICTS: Record<Verdict, VerdictText> = {
  layak: { icon: "✅", label: words("Layak pool", "Good to pool"), tone: "good", meaning: words("Skor tinggi, hasil LP 24 jam positif, dan cocok dengan data chain.", "High score, positive 24h LP return, and matches on-chain data.") },
  pantau: { icon: "👀", label: words("Pantau dulu", "Watch first"), tone: "warn", meaning: words("Belum memenuhi semua syarat layak.", "Does not meet every requirement yet.") },
  lewati: { icon: "💤", label: words("Lewati", "Skip"), tone: "muted", meaning: words("Imbal hasil atau aktivitasnya kalah dari pool lain.", "Its yield or activity trails other pools.") },
  hindari: { icon: "⛔", label: words("Hindari", "Avoid"), tone: "bad", meaning: words("Ada risiko serius yang ditemukan.", "Serious risks were found.") }
}

export const verdictLabel = (verdict: Verdict): string => tell(VERDICTS[verdict].label)

const GROUPS: Record<CriterionGroup, Words> = {
  yield: words("Imbal hasil", "Yield"),
  activity: words("Aktivitas", "Activity"),
  liquidity: words("Likuiditas", "Liquidity"),
  price: words("Harga", "Price"),
  token: words("Token", "Token")
}
export const groupLabel = (group: CriterionGroup): string => tell(GROUPS[group])

export const describeVerification = (verification: Verification): { text: string; tone: Tone } => {
  switch (verification.kind) {
    case "verified":
      return { text: say(`Cocok dengan akun pool di Solana (slot ${verification.slot})`, `Matches the pool account on Solana (slot ${verification.slot})`), tone: "good" }
    case "mismatch":
      return { text: `${say("Tidak cocok dengan Solana", "Does not match Solana")}. ${verification.problems.map(tell).join(". ")}`, tone: "bad" }
    case "unavailable":
      return { text: `${say("Belum bisa dicek ke Solana", "Could not be checked on Solana")}: ${tell(verification.reason)}`, tone: "warn" }
  }
}

const REASONS_SHOWN = 3
const impact = ({ score, weight }: CriterionResult): number => (score - 0.5) * weight

const describe = ({ label, unit, value }: CriterionResult): string => `${tell(label)} ${withUnit(value, unit)}`

/** Kriteria yang paling mengangkat dan paling menekan skor. */
export const reasons = (criteria: ReadonlyArray<CriterionResult>): { strengths: ReadonlyArray<string>; weaknesses: ReadonlyArray<string> } => {
  const ranked = criteria.toSorted((a, b) => impact(b) - impact(a))
  return {
    strengths: ranked.filter((criterion) => impact(criterion) > 0).slice(0, REASONS_SHOWN).map(describe),
    weaknesses: ranked.toReversed().filter((criterion) => impact(criterion) < 0).slice(0, REASONS_SHOWN).map(describe)
  }
}

/** Alasan verdict: risiko yang memblokir atau menahan, atau arti umumnya bila tidak ada. */
export const explainVerdict = (verdict: Verdict, risks: ReadonlyArray<Risk>): string => {
  const severity = verdict === "hindari" ? "block" : "hold"
  const messages = verdict === "lewati" ? [] : risks.filter((risk) => risk.severity === severity).map(({ message }) => tell(message))
  return messages.length === 0 ? tell(VERDICTS[verdict].meaning) : [...new Set(messages)].map((message) => `${message}.`).join(" ")
}

/** Token yang diblokir tetap diblokir walau belum punya pool. */
export const tokenVerdict = ({ focus, mintRisks }: Pick<TokenReport, "focus" | "mintRisks">): Verdict | null =>
  mintRisks.some(({ severity }) => severity === "block") ? "hindari" : focus?.verdict ?? null

export const kindLabel = ({ kind }: Pick<Pool, "kind">): string => (kind === "dlmm" ? "DLMM" : "DLMM Pro")

/** Untuk laporan teks, yang tidak punya lencana. */
export const poolTitle = ({ kind, name }: Pick<Pool, "kind" | "name">): string => (kind === "dlmm" ? name : `${name} (Pro)`)

export const stepName = ({ kind }: Pick<Pool, "kind">): string => (kind === "dlmm" ? "Bin step" : "Tick spacing")

export const stepLabel = ({ kind, step }: Pick<Pool, "kind" | "step">): string => `${kind === "dlmm" ? "Bin" : "Tick"} ${step}`

/** Null untuk DLMM Pro: satu rentang tick bisa menutup rentang harga berapa pun. */
export const binsInRange = ({ estimate, pool }: PoolAssessment): number | null =>
  pool.kind !== "dlmm" || estimate === null || estimate.rangeLow <= 0
    ? null
    : Math.max(1, Math.ceil(Math.log(estimate.rangeHigh / estimate.rangeLow) / Math.log(1 + pool.step / 10_000)))

export const netResult = ({ estimate }: PoolAssessment): string =>
  estimate === null ? say("tidak tersedia", "unavailable") : signedPercent(estimate.netPct)

export const totalFeePct = ({ pool }: PoolAssessment): string => percent(pool.baseFeePct + pool.variableFeePct)

/** Pool yang belum sehari dihitung sejak lahir, jadi labelnya tidak boleh menyebut 24 jam. */
export const resultLabel = ({ pool }: PoolAssessment, now: number): string =>
  now - pool.createdAt < 86_400_000 ? say("Hasil LP sejak pool lahir", "LP return since pool launch") : say("Hasil LP 24 jam", "LP return 24h")

export const ESTIMATE_NOTE = words(
  "Hasil LP 24 jam = fee ditambah perubahan nilai posisi bila modal disebar rata di rentang harga 24 jam terakhir. Ini hitungan ke belakang, bukan ramalan.",
  "24h LP return = fees plus the change in position value if capital was spread evenly across the last 24 hours' price range. It looks backward and is not a forecast."
)
export const LABEL_NOTE = words(
  "Label KOL berasal dari Jupiter atau data/wallet-labels.json, bukan dari chain. Saldonya sudah dibaca ulang dari Solana. KOL yang tidak berlabel tidak akan terlihat di sini.",
  "KOL labels come from Jupiter or data/wallet-labels.json, not from the chain. Balances were read again from Solana. Unlabelled KOLs will not show up here."
)
