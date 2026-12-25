import type { PoolAssessment, Verdict } from "../domain/Assessment.ts"
import type { ScreenResult } from "../domain/Report.ts"
import { type Block, type Document, paragraph, section, text } from "./Document.ts"
import { compact, percent, usd } from "./format.ts"
import { ICON } from "./icons.ts"
import { poolUrl } from "./links.ts"
import { netCell, poolDetail, verdictCell } from "./poolBlocks.ts"
import { ESTIMATE_NOTE, netResult, poolTitle, verdictLabel, VERDICTS } from "./summary.ts"
import { say, tell } from "./language.ts"

export interface ScreenView {
  /** Indeks pool pertama yang ditampilkan. */
  readonly offset?: number
  readonly limit: number
  readonly showsDetail: boolean
}

const VERDICT_ORDER: ReadonlyArray<Verdict> = ["layak", "pantau", "lewati", "hindari"]

const feePerHour = ({ pool }: PoolAssessment): string => {
  const hour = pool.pace.find(({ timeframe }) => timeframe === "1h")
  return hour === undefined ? "n/a" : percent(hour.feeTvlPct)
}

const overview = (pools: ReadonlyArray<PoolAssessment>, offset: number): Block => ({
  kind: "table",
  columns: [
    { title: "#", align: "right" },
    { title: "Pool", align: "left" },
    { title: "Verdict", align: "left", wideOnly: true },
    { title: say("Skor", "Score"), align: "right" },
    { title: say("Fee/TVL 24j", "Fee/TVL 24h"), align: "right" },
    { title: say("Fee/TVL 1j", "Fee/TVL 1h"), align: "right", wideOnly: true },
    { title: say("Hasil LP", "LP return"), align: "right" },
    { title: "TVL", align: "right", wideOnly: true },
    { title: say("Volume 24j", "Volume 24h"), align: "right", wideOnly: true },
    { title: say("Trader", "Traders"), align: "right", wideOnly: true },
    { title: "Bin/tick", align: "right", wideOnly: true },
    { title: say("Alamat pool", "Pool address"), align: "left", wideOnly: true }
  ],
  rows: pools.map((assessment, i) => {
    const { pool, score } = assessment
    return [
      text(String(offset + i + 1), "muted"),
      { text: poolTitle(pool), href: poolUrl(pool) },
      verdictCell(assessment),
      text(score.toFixed(0)),
      text(percent(pool.day.feeTvlPct)),
      text(feePerHour(assessment)),
      netCell(assessment),
      text(usd(pool.tvl)),
      text(usd(pool.day.volume)),
      text(compact(pool.day.uniqueTraders)),
      text(String(pool.step)),
      { copy: pool.address, href: poolUrl(pool) }
    ]
  })
})

export const screenDocument = (result: ScreenResult, { limit, offset = 0, showsDetail }: ScreenView): Document => {
  const shown = result.pools.slice(offset, offset + limit)
  const counts = VERDICT_ORDER.map((verdict) => {
    const count = result.pools.filter((assessment) => assessment.verdict === verdict).length
    return `${VERDICTS[verdict].icon} ${count} ${verdictLabel(verdict).toLowerCase()}`
  })
  const verified = result.pools.filter(({ verification }) => verification.kind === "verified").length
  return {
    title: text(`${ICON.screen} Screening Meteora DLMM`),
    blocks: [
      paragraph(`${result.scanned} ${say("pool dinilai", "pools rated")}: ${counts.join(", ")}.`),
      paragraph(
        say(
          `Filter: TVL minimal ${usd(result.filter.minTvl)}, volume 24 jam minimal ${usd(result.filter.minVolume)}. ${verified} dari ${result.scanned} pool cocok dengan data Solana.`,
          `Filter: minimum TVL ${usd(result.filter.minTvl)}, minimum 24h volume ${usd(result.filter.minVolume)}. ${verified} of ${result.scanned} pools match Solana data.`
        ),
        "muted"
      ),
      shown.length === 0
        ? paragraph(say("Tidak ada pool yang lolos filter. Coba turunkan batas TVL atau volume.", "No pool passed the filter. Try a lower TVL or volume."), "warn")
        : overview(shown, offset),
      ...(showsDetail
        ? shown.map((assessment, i) =>
          section(
            `${VERDICTS[assessment.verdict].icon} ${offset + i + 1}. ${assessment.pool.name}: ${verdictLabel(assessment.verdict)}, ${say("skor", "score")} ${assessment.score.toFixed(0)}, ${say("hasil LP", "LP return")} ${netResult(assessment)}`,
            poolDetail(assessment, result.generatedAt),
            false
          )
        )
        : [])
    ],
    links: [],
    footnote: tell(ESTIMATE_NOTE)
  }
}
