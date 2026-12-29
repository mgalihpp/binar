import type { RadarHit, RadarResult, Signal } from "../domain/Radar.ts"
import type { TokenReport } from "../domain/Report.ts"
import { type Block, type Document, paragraph, section, text } from "./Document.ts"
import { age, compact, percent, signedPercent, usd } from "./format.ts"
import { ICON } from "./icons.ts"
import { poolUrl, tokenLinks } from "./links.ts"
import { netCell, poolDetail, reasonList, verdictCell } from "./poolBlocks.ts"
import { ESTIMATE_NOTE, explainVerdict, poolTitle, resultLabel, verdictLabel, VERDICTS } from "./summary.ts"
import { insiderFacts } from "./tokenDocument.ts"
import { words } from "../domain/Words.ts"
import { say, tell } from "./language.ts"

const times = (ratio: number | null): string => (ratio === null ? "" : ` ${ratio.toFixed(1)}x`)

export const signalLabel = ({ kind, ratio }: Signal): string =>
  ({
    "volume-spike": `${ICON.spike} ${say("Volume melonjak", "Volume spike")}`,
    "lp-rush": `${ICON.rush} ${say("Ramai buka LP", "LP rush")}`,
    "new-pool": `${ICON.fresh} ${say("Pool baru ramai", "Busy new pool")}`
  })[kind] + times(ratio)

const signalLabels = ({ signals }: RadarHit): string => signals.map(signalLabel).join(" + ")

const RADAR_NOTE = words(
  "Lonjakan dibandingkan dengan rata-rata per 30 menit pool itu sendiri selama 24 jam. Koin baru yang ramai dalam 30 menit terakhir ikut masuk, tanpa harus melonjak. Pool yang ramai belum tentu untung, jadi cek dulu risikonya.",
  "Spikes are measured against the pool's own 30-minute average over 24 hours. Busy new coins from the last 30 minutes are included even without a spike. A busy pool isn't always a profitable one, so check the risks first."
)

const pulseFacts = ({ assessment, pulse }: RadarHit, now: number): Block => ({
  kind: "facts",
  facts: [
    [say("Volume 30 menit", "Volume 30m"), text(`${usd(pulse.volume)} ${say("dari", "from")} ${compact(pulse.uniqueTraders)} ${say("trader", "traders")}`)],
    [say("Posisi LP baru 30 menit", "New LP positions 30m"), text(compact(pulse.positionsCreated))],
    [say("LP aktif 30 menit", "Active LPs 30m"), text(compact(pulse.uniqueLps))],
    [say("Setoran bersih 30 menit", "Net deposits 30m"), text(usd(pulse.netDeposits), pulse.netDeposits >= 0 ? "good" : "bad")],
    [say("Fee/TVL 30 menit", "Fee/TVL 30m"), text(percent(pulse.feeTvlPct))],
    ["TVL", text(usd(assessment.pool.tvl))],
    [say("Umur pool", "Pool age"), text(age(assessment.pool.createdAt, now))]
  ]
})

interface RadarView {
  readonly offset?: number
  readonly limit?: number
}

export const radarDocument = (
  { generatedAt, hits: allHits, scanned }: RadarResult,
  { limit = allHits.length, offset = 0 }: RadarView = {}
): Document => {
  const hits = allHits.slice(offset, offset + limit)
  return {
  title: text(`${ICON.radar} Radar Meteora DLMM`),
  blocks: hits.length === 0
    ? [paragraph(say(`Belum ada lonjakan. ${scanned} pool dipantau dalam 30 menit terakhir.`, `No spikes right now. ${scanned} pools watched over the last 30 minutes.`))]
    : [
      paragraph(say(`${allHits.length} dari ${scanned} pool yang dipantau sedang lebih ramai dari biasanya.`, `${allHits.length} of ${scanned} watched pools are busier than usual.`)),
      {
        kind: "table",
        columns: [
          { title: "Pool", align: "left" },
          { title: say("Sinyal", "Signal"), align: "left" },
          { title: "Volume 30m", align: "right" },
          { title: say("LP baru", "New LPs"), align: "right" },
          { title: say("Trader", "Traders"), align: "right", wideOnly: true },
          { title: say("Skor", "Score"), align: "right", wideOnly: true },
          { title: "Verdict", align: "left", wideOnly: true },
          { title: say("Alamat pool", "Pool address"), align: "left", wideOnly: true }
        ],
        rows: hits.map((hit) => {
          const { assessment, pulse } = hit
          return [
            { text: poolTitle(assessment.pool), href: poolUrl(assessment.pool) },
            text(signalLabels(hit)),
            text(usd(pulse.volume)),
            text(compact(pulse.positionsCreated)),
            text(compact(pulse.uniqueTraders)),
            text(assessment.score.toFixed(0)),
            verdictCell(assessment),
            { copy: assessment.pool.address, href: poolUrl(assessment.pool) }
          ]
        })
      },
      ...hits.map((hit) =>
        section(`${poolTitle(hit.assessment.pool)}: ${signalLabels(hit)}`, [
          pulseFacts(hit, generatedAt),
          ...poolDetail(hit.assessment, generatedAt)
        ], false)
      )
    ],
  links: [],
  footnote: tell(RADAR_NOTE)
  }
}

/** Null bila laporan token gagal dibaca; kabarnya tetap dikirim. */
export const alertDocument = (hit: RadarHit, report: TokenReport | null, now: number): Document => {
  const { assessment } = hit
  const { pool, score, verdict } = assessment
  return {
    title: text(`${poolTitle(pool)}: ${signalLabels(hit)}`),
    blocks: [
      paragraph(`${VERDICTS[verdict].icon} ${verdictLabel(verdict)}, ${say("skor", "score")} ${score.toFixed(0)}/100. ${explainVerdict(verdict, assessment.risks)}`, VERDICTS[verdict].tone),
      pulseFacts(hit, now),
      {
        kind: "facts",
        facts: [
          [resultLabel(assessment, now), netCell(assessment)],
          [say("Fee/TVL 24 jam", "Fee/TVL 24h"), text(percent(pool.day.feeTvlPct))],
          [say("Harga vs puncak 24 jam", "Price vs 24h high"), text(pool.day.maxPrice > 0 ? signedPercent((pool.price / pool.day.maxPrice - 1) * 100) : say("tidak tersedia", "unavailable"))],
          [say("Alamat pool", "Pool address"), { copy: pool.address, href: poolUrl(pool) }],
          [say("Alamat token", "Token address"), { copy: pool.base.address }]
        ]
      },
      section(`${ICON.holders} ${say("Siapa yang pegang", "Who's in it")}`, report === null
        ? [paragraph(say("Data wallet belum bisa dibaca. Tekan Cek token untuk mencoba lagi.", "Couldn't read wallet data. Tap Check token to try again."), "warn")]
        : [{ kind: "facts", facts: insiderFacts(report) }]),
      section(`${ICON.reasons} ${say("Alasan dan risiko", "Reasons and risks")}`, [reasonList(assessment)]),
      section(`${ICON.pool} ${say("Data lengkap pool", "Full pool data")}`, poolDetail(assessment, now), false)
    ],
    links: tokenLinks(pool.base.address),
    footnote: `${tell(RADAR_NOTE)} ${tell(ESTIMATE_NOTE)}`
  }
}
