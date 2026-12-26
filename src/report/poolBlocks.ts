import type { PoolAssessment } from "../domain/Assessment.ts"
import type { CriterionGroup } from "../domain/Criteria.ts"
import type { Risk } from "../domain/Risk.ts"
import { type Block, type Inline, section, type Text, text, type Tone } from "./Document.ts"
import {
  age,
  compact,
  percent,
  price,
  signedPercent,
  timeframeLabel,
  usd,
  withUnit
} from "./format.ts"
import { ICON } from "./icons.ts"
import { poolUrl } from "./links.ts"
import { binsInRange, describeVerification, groupLabel, kindLabel, netResult, reasons, resultLabel, stepName, totalFeePct, verdictLabel, VERDICTS } from "./summary.ts"
import { say, tell } from "./language.ts"

const DAY_MS = 86_400_000
/** API mengisi tepat 0 bila hari sebelumnya belum ada datanya. */
const versusPreviousDay = (value: number, createdAt: number, now: number): string =>
  value === 0 || now - createdAt < 2 * DAY_MS ? say("belum ada data pembanding", "no earlier data yet") : signedPercent(value)

const signTone = (value: number): Tone => (value > 0 ? "good" : value < 0 ? "bad" : "muted")
const change = (value: number): Text => text(signedPercent(value), signTone(value))
const scoreTone = (score: number): Tone => (score >= 0.65 ? "good" : score >= 0.4 ? "warn" : "bad")

const RISK_TONE = { block: "bad", hold: "warn", warn: "warn" } as const satisfies Record<Risk["severity"], Tone>

export const riskItems = (risks: ReadonlyArray<Risk>): ReadonlyArray<Text> =>
  risks.map(({ message, severity }) => text(tell(message), RISK_TONE[severity]))

export const netCell = (assessment: PoolAssessment): Text =>
  text(netResult(assessment), assessment.estimate === null ? "muted" : signTone(assessment.estimate.netPct))

export const verdictCell = ({ verdict }: PoolAssessment): Text => text(`${VERDICTS[verdict].icon} ${verdictLabel(verdict)}`, VERDICTS[verdict].tone)

export const reasonList = (assessment: PoolAssessment): Block => {
  const { strengths, weaknesses } = reasons(assessment.criteria)
  return {
    kind: "list",
    items: [
      ...strengths.map((reason) => text(reason, "good")),
      ...weaknesses.map((reason) => text(reason, "warn")),
      ...riskItems(assessment.risks)
    ]
  }
}

const identityFacts = ({ pool }: PoolAssessment, now: number): Block => ({
  kind: "facts",
  facts: [
    [say("Alamat pool", "Pool address"), { copy: pool.address, href: poolUrl(pool) }],
    [say("Alamat token", "Token address"), { copy: pool.base.address }],
    [say("Harga sekarang", "Current price"), text(`${price(pool.price)} ${pool.quote.symbol}`)],
    [say("Jenis pool", "Pool type"), text(kindLabel(pool))],
    [stepName(pool), text(`${pool.step} (${percent(pool.step / 100)} per ${pool.kind === "dlmm" ? "bin" : "tick"})`)],
    [say("Umur pool", "Pool age"), text(age(pool.createdAt, now))],
    ["Farm", text(pool.hasFarm ? say("ada", "yes") : say("tidak ada", "none"))]
  ]
})

const yieldFacts = (assessment: PoolAssessment, now: number): Block => {
  const { estimate, pool } = assessment
  const bins = binsInRange(assessment)
  const estimated: ReadonlyArray<readonly [string, Inline]> = estimate === null
    ? [[resultLabel(assessment, now), text(say("tidak tersedia", "unavailable"), "muted")]]
    : [
      [resultLabel(assessment, now), netCell(assessment)],
      [say("Dari fee", "From fees"), change(estimate.feePct)],
      [say("Dari perubahan nilai posisi", "From change in position value"), change(estimate.valueChangePct)],
      [say("Dibanding hold", "Versus holding"), change(estimate.divergencePct)],
      [
        say("Rentang harga", "Price range"),
        text(`${price(estimate.rangeLow)} ${say("sampai", "to")} ${price(estimate.rangeHigh)} ${pool.quote.symbol}`)
      ],
      ...(bins === null ? [] : [[say("Bin untuk menutup rentang itu", "Bins to cover that range"), text(String(bins))] as const])
    ]
  return {
    kind: "facts",
    facts: [
      ...estimated,
      [say("Fee swap sekarang", "Current swap fee"), text(`${totalFeePct(assessment)} (${say("dasar", "base")} ${percent(pool.baseFeePct)}, ${say("dinamis", "dynamic")} ${percent(pool.variableFeePct)})`)]
    ]
  }
}

const paceTable = ({ pool }: PoolAssessment): Block =>
  pool.pace.length === 0
    ? { kind: "text", content: text(say("Meteora tidak menyediakan rincian fee per periode untuk pool ini.", "Meteora doesn't provide a fee breakdown by period for this pool."), "muted") }
    : {
      kind: "table",
      columns: [
        { title: say("Periode", "Period"), align: "left" },
        { title: "Fee/TVL", align: "right" },
        { title: say("Per jam", "Per hour"), align: "right" },
        { title: "Fee", align: "right" },
        { title: "Volume", align: "right" }
      ],
      rows: pool.pace.map(({ fee, feeTvlPct, hours, timeframe, volume }) => [
        text(timeframeLabel(timeframe)),
        text(percent(feeTvlPct)),
        text(percent(feeTvlPct / hours)),
        text(usd(fee)),
        text(usd(volume))
      ])
    }

const liquidityFacts = ({ pool }: PoolAssessment, now: number): Block => ({
  kind: "facts",
  facts: [
    ["TVL", text(`${usd(pool.tvl)} (${versusPreviousDay(pool.day.tvlChangePct, pool.createdAt, now)})`)],
    [say("TVL aktif", "Active TVL"), text(usd(pool.activeTvl))],
    [say("Setoran 24 jam", "Deposits 24h"), text(usd(pool.day.deposits))],
    [say("Penarikan 24 jam", "Withdrawals 24h"), text(usd(pool.day.withdrawals))],
    [say("Aliran bersih", "Net flow"), text(usd(pool.day.netDeposits), signTone(pool.day.netDeposits))],
    [say("Posisi aktif", "Active positions"), text(`${compact(pool.activePositions)} ${say("dari", "of")} ${compact(pool.openPositions)} (${percent(pool.activePositionsPct)})`)],
    [say("Posisi dibuat 24 jam", "Positions opened 24h"), text(compact(pool.day.positionsCreated))],
    [say("Jumlah LP", "LPs"), text(`${compact(pool.totalLps)}, ${compact(pool.day.uniqueLps)} ${say("aktif 24 jam", "active in 24h")}`)],
    [say("Likuiditas terkunci", "Locked liquidity"), text(`${percent(pool.permanentLockPct)} ${say("permanen", "permanent")}, ${percent(pool.vestingLockPct)} vesting`)]
  ]
})

const activityFacts = ({ pool: { createdAt, day } }: PoolAssessment, now: number): Block => ({
  kind: "facts",
  facts: [
    [say("Volume 24 jam", "Volume 24h"), text(`${usd(day.volume)} (${versusPreviousDay(day.volumeChangePct, createdAt, now)})`)],
    [say("Fee 24 jam", "Fees 24h"), text(`${usd(day.fee)} (${versusPreviousDay(day.feeChangePct, createdAt, now)})`)],
    ["Volume / TVL", text(percent(day.volumeTvlPct))],
    [say("Volume / TVL aktif", "Volume / active TVL"), text(percent(day.volumeActiveTvlPct))],
    [say("Swap", "Swaps"), text(compact(day.swapCount))],
    [say("Trader unik", "Unique traders"), text(compact(day.uniqueTraders))],
    [say("Volatilitas", "Volatility"), text(day.volatility.toFixed(2))],
    [say("Korelasi harga kedua token", "Price correlation between the tokens"), text(day.correlation.toFixed(2))]
  ]
})

const GROUP_ORDER: ReadonlyArray<CriterionGroup> = ["yield", "activity", "liquidity", "price", "token"]

export const criteriaTable = ({ criteria }: PoolAssessment): Block => ({
  kind: "table",
  columns: [
    { title: say("Kriteria", "Criterion"), align: "left" },
    { title: say("Nilai", "Value"), align: "right" },
    { title: say("Skor", "Score"), align: "right" },
    { title: say("Bobot", "Weight"), align: "right" },
    { title: say("Kelompok", "Group"), align: "left", wideOnly: true }
  ],
  rows: criteria
    .toSorted((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))
    .map(({ group, label, score, unit, value, weight }) => [
      text(tell(label)),
      text(withUnit(value, unit)),
      text((score * 100).toFixed(0), scoreTone(score)),
      text(String(weight)),
      text(groupLabel(group), "muted")
    ])
})

/** Semua data satu pool, tanpa ada yang dipotong. */
export const poolDetail = (assessment: PoolAssessment, now: number): ReadonlyArray<Block> => {
  const verification = describeVerification(assessment.verification)
  return [
    identityFacts(assessment, now),
    { kind: "text", content: text(verification.text, verification.tone) },
    section(`${ICON.reasons} ${say("Alasan", "Reasons")}`, [reasonList(assessment)]),
    section(`${ICON.yield} ${say("Imbal hasil", "Yield")}`, [yieldFacts(assessment, now)]),
    section(`${ICON.time} ${say("Fee per periode", "Fees by period")}`, [paceTable(assessment)]),
    section(`${ICON.activity} ${say("Aktivitas", "Activity")}`, [activityFacts(assessment, now)]),
    section(`${ICON.liquidity} ${say("Likuiditas", "Liquidity")}`, [liquidityFacts(assessment, now)]),
    section(`${ICON.score} ${say("Rincian skor", "Score breakdown")}`, [criteriaTable(assessment)], false)
  ]
}
