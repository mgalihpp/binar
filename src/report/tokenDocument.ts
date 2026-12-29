import type { MintFacts } from "../domain/Mint.ts"
import type { Section } from "../domain/OnChain.ts"
import type { TokenReport } from "../domain/Report.ts"
import { labelledName, type HolderReport, type LabelReport, type LpReport, type OnChainIdentity, type WalletLabel } from "../domain/Wallet.ts"
import { type Block, type Document, type Inline, paragraph, section, text } from "./Document.ts"
import { age, compact, percent, price, usd } from "./format.ts"
import { ICON } from "./icons.ts"
import { accountUrl, tokenLinks, xUrl } from "./links.ts"
import { netCell, poolDetail, riskItems, verdictCell } from "./poolBlocks.ts"
import { ESTIMATE_NOTE, explainVerdict, LABEL_NOTE, poolTitle, resultLabel, stepLabel, tokenVerdict, verdictLabel, VERDICTS } from "./summary.ts"
import { say, tell } from "./language.ts"

const whenOk = <A>(result: Section<A>, render: (data: A) => ReadonlyArray<Block>): ReadonlyArray<Block> =>
  result.status === "ok" ? render(result.data) : [paragraph(`${say("Data tidak tersedia.", "Data unavailable.")} ${tell(result.reason)}`, "warn")]

const summarise = <A>(result: Section<A>, render: (data: A) => string): Inline =>
  result.status === "ok" ? text(render(result.data)) : text(say("tidak tersedia", "unavailable"), "muted")

const wallet = (address: string): Inline => ({ copy: address, href: accountUrl(address) })

const nameOf = (label: WalletLabel | null, identity: OnChainIdentity): Inline => {
  if (label !== null) return label.twitter === null ? text(labelledName(label)) : { text: labelledName(label), href: xUrl(label.twitter) }
  if (identity.twitter !== null) return { text: `@${identity.twitter}`, href: xUrl(identity.twitter) }
  return identity.domain === null ? text(say("tanpa nama", "unnamed"), "muted") : text(identity.domain)
}

const kindOf = ({ kind }: WalletLabel): string =>
  ({ kol: "KOL", "top-trader": "Top trader", exchange: say("Bursa", "Exchange") })[kind]

const kolSummary = ({ holdings }: LabelReport): string => {
  const kols = holdings.filter(({ label }) => label.kind === "kol")
  if (kols.length === 0) return say("tidak ada", "none")
  const total = kols.reduce((sum, { supplyPct }) => sum + supplyPct, 0)
  return say(`${kols.length} KOL, total ${percent(total)} suplai`, `${kols.length} ${kols.length === 1 ? "KOL" : "KOLs"}, ${percent(total)} of supply`)
}

/** Ringkasan siapa yang ada di token ini. */
export const insiderFacts = (report: TokenReport): ReadonlyArray<readonly [string, Inline]> => [
  [`${ICON.kol} KOL`, summarise(report.labels, kolSummary)],
  [`${ICON.smart} Smart LP`, summarise(report.lps, ({ checkedCount, smartCount }) => say(`${smartCount} dari ${checkedCount} LP terbesar`, `${smartCount} of the ${checkedCount} largest LPs`))],
  [`${ICON.whale} ${say("Holder besar", "Large holders")}`, summarise(report.holders, ({ whaleCount }) => (whaleCount === 0 ? say("tidak ada", "none") : `${whaleCount} ${say("wallet", whaleCount === 1 ? "wallet" : "wallets")}`))],
  [`${ICON.holders} ${say("10 holder terbesar", "Top 10 holders")}`, summarise(report.holders, ({ top10Pct }) => say(`${percent(top10Pct)} suplai`, `${percent(top10Pct)} of supply`))]
]

/** Pool yang diminta belum tentu yang terbaik, jadi sebutannya berbeda. */
const focusLabel = ({ focus, pools }: Pick<TokenReport, "focus" | "pools">): string =>
  focus === null || focus.pool.address === pools[0]?.pool.address ? say("Pool terbaik", "Best pool") : say("Pool ini", "This pool")

const conclusion = (report: TokenReport): ReadonlyArray<Block> => {
  const verdict = tokenVerdict(report)
  const { focus } = report
  return [
    verdict === null
      ? paragraph(say("Belum bisa dinilai karena token ini belum punya pool Meteora DLMM.", "Can't rate this token yet because it has no Meteora DLMM pool."), "warn")
      : paragraph(`${VERDICTS[verdict].icon} ${verdictLabel(verdict)}. ${explainVerdict(verdict, [...report.mintRisks, ...(focus?.risks ?? [])])}`, VERDICTS[verdict].tone),
    {
      kind: "facts",
      facts: [
        [`${ICON.best} ${focusLabel(report)}`, focus === null ? text(say("tidak ada", "none"), "muted") : text(`${poolTitle(focus.pool)}, ${stepLabel(focus.pool).toLowerCase()}, ${say("skor", "score")} ${focus.score.toFixed(0)}`)],
        ...(focus === null ? [] : [[`${ICON.yield} ${resultLabel(focus, report.generatedAt)}`, netCell(focus)] as const]),
        ...insiderFacts(report)
      ]
    }
  ]
}

const tokenFacts = ({ facts, generatedAt, token }: TokenReport): Block => ({
  kind: "facts",
  facts: [
    [say("Alamat token", "Token address"), { copy: facts.address, href: accountUrl(facts.address) }],
    ...(token === null ? [] : [
      [say("Harga", "Price"), text(`$${price(token.priceUsd)}`)],
      ["Market cap", text(usd(token.marketCap))],
      ["FDV", text(usd(token.fdv))],
      ["Holder", text(compact(token.holders))],
      [say("Umur token", "Token age"), text(age(token.createdAt, generatedAt))],
      [say("Skor organik", "Organic score"), text(`${token.organicScore.toFixed(0)}/100`)],
      [say("Porsi dev", "Dev share"), text(percent(token.devBalancePct))],
      [say("Terverifikasi", "Verified"), text(token.isVerified ? say("ya", "yes") : say("tidak", "no"), token.isVerified ? "good" : "muted")]
    ] as const),
    [say("Suplai", "Supply"), text(compact(facts.supply))]
  ]
})

const authority = (value: string | null): Inline => (value === null ? text(say("sudah dilepas", "revoked"), "good") : { copy: value, href: accountUrl(value) })

const safetyFacts = (facts: MintFacts): Block => ({
  kind: "facts",
  facts: [
    ["Program", text(facts.program === "spl-token" ? "SPL Token" : "Token-2022")],
    ["Mint authority", authority(facts.mintAuthority)],
    ["Freeze authority", authority(facts.freezeAuthority)],
    [say("Pajak transfer", "Transfer tax"), text(percent(facts.transferFeeBps / 100), facts.transferFeeBps > 0 ? "bad" : "good")],
    ["Permanent delegate", facts.permanentDelegate === null ? text(say("tidak ada", "none"), "good") : authority(facts.permanentDelegate)],
    ["Transfer hook", facts.transferHookProgram === null ? text(say("tidak ada", "none"), "good") : authority(facts.transferHookProgram)],
    [say("Dibaca di slot", "Read at slot"), text(String(facts.slot), "muted")]
  ]
})

const warnings = ({ mintRisks, token }: TokenReport): Block => {
  const items = [
    ...riskItems(mintRisks),
    ...(token?.warnings ?? []).map(({ message }) => text(`${say("Catatan Meteora", "Meteora note")}: ${message}`, "warn"))
  ]
  return items.length === 0 ? paragraph(say("Tidak ditemukan risiko di kontraknya.", "No contract risks found."), "good") : { kind: "list", items }
}

const labelBlocks = ({ checkedCount, holdings }: LabelReport): ReadonlyArray<Block> => [
  holdings.length === 0
    ? paragraph(say(`Dari ${checkedCount} wallet berlabel yang dicek, tidak ada yang masih memegang token ini.`, `None of the ${checkedCount} labelled wallets checked still hold this token.`))
    : {
      kind: "table",
      columns: [
        { title: say("Nama", "Name"), align: "left" },
        { title: say("Jenis", "Type"), align: "left", wideOnly: true },
        { title: say("Suplai", "Supply"), align: "right" },
        { title: say("Nilai", "Value"), align: "right" },
        { title: "Wallet", align: "left" },
        { title: say("Sumber", "Source"), align: "left", wideOnly: true }
      ],
      rows: holdings.map(({ label, supplyPct, valueUsd }) => [
        nameOf(label, { domain: null, twitter: null }),
        text(kindOf(label)),
        text(percent(supplyPct)),
        text(usd(valueUsd)),
        wallet(label.address),
        text(label.source, "muted")
      ])
    },
  paragraph(tell(LABEL_NOTE), "muted")
]

const lpBlocks = (lps: LpReport): ReadonlyArray<Block> => [
  paragraph(
    say(
      `${lps.ownerCount} LP memegang ${lps.positionCount} posisi. Dari ${lps.checkedCount} LP terbesar, ${lps.smartCount} termasuk smart LP. Syaratnya sudah menutup minimal 30 posisi dan untung bersih minimal 5 SOL di semua pool DLMM.`,
      `${lps.ownerCount} LPs hold ${lps.positionCount} positions. Of the ${lps.checkedCount} largest, ${lps.smartCount} ${lps.smartCount === 1 ? "is a smart LP" : "are smart LPs"}. A smart LP has closed at least 30 positions with at least 5 SOL net profit across all DLMM pools.`
    )
  ),
  {
    kind: "table",
    columns: [
      { title: "Wallet", align: "left" },
      { title: "Smart", align: "left" },
      { title: "PnL SOL", align: "right" },
      { title: "PnL USD", align: "right", wideOnly: true },
      { title: say("Ditutup", "Closed"), align: "right" },
      { title: say("Posisi di sini", "Positions here"), align: "right", wideOnly: true },
      { title: say("Nama", "Name"), align: "left", wideOnly: true }
    ],
    rows: lps.wallets.map(({ address, identity, isSmart, label, positions, record }) => [
      wallet(address),
      isSmart ? text(say("ya", "yes"), "good") : text(say("tidak", "no"), "muted"),
      text(`${record.pnlSol > 0 ? "+" : ""}${compact(record.pnlSol)}`, record.pnlSol > 0 ? "good" : "bad"),
      text(usd(record.pnlUsd)),
      text(compact(record.closedPositions)),
      text(String(positions)),
      nameOf(label, identity)
    ])
  }
]

const holderBlocks = (holders: HolderReport): ReadonlyArray<Block> => [
  paragraph(
    say(
      `${holders.holderCount === null ? "Jumlah holder tidak dihitung." : `${compact(holders.holderCount)} holder dengan saldo.`} 10 wallet terbesar memegang ${percent(holders.top10Pct)}. Pool dan program memegang ${percent(holders.programPct)}, tapi tidak dihitung sebagai holder besar. Holder besar memegang minimal 1% suplai atau $100K.`,
      `${holders.holderCount === null ? "Holders were not counted." : `${compact(holders.holderCount)} holders with a balance.`} The 10 largest wallets hold ${percent(holders.top10Pct)}. Pools and programs hold ${percent(holders.programPct)} but don't count as large holders. A large holder has at least 1% of supply or $100K.`
    )
  ),
  {
    kind: "table",
    columns: [
      { title: "Wallet", align: "left" },
      { title: say("Suplai", "Supply"), align: "right" },
      { title: say("Nilai", "Value"), align: "right" },
      { title: say("Besar", "Large"), align: "left" },
      { title: say("Nama", "Name"), align: "left", wideOnly: true }
    ],
    rows: holders.wallets.map(({ address, identity, isWhale, label, supplyPct, valueUsd }) => [
      wallet(address),
      text(percent(supplyPct)),
      text(usd(valueUsd)),
      isWhale ? text(say("ya", "yes"), "warn") : text(say("tidak", "no"), "muted"),
      nameOf(label, identity)
    ])
  }
]

const poolBlocks = ({ focus, generatedAt, poolCount, pools }: TokenReport): ReadonlyArray<Block> => [
  paragraph(
    poolCount > pools.length
      ? say(`Menampilkan ${pools.length} dari total ${poolCount} pool.`, `Showing ${pools.length} of ${poolCount} pools.`)
      : say(`Token ini punya ${poolCount} pool DLMM.`, `This token has ${poolCount} DLMM ${poolCount === 1 ? "pool" : "pools"}.`)
  ),
  {
    kind: "table",
    columns: [
      { title: "Pool", align: "left" },
      { title: "Bin/tick", align: "right" },
      { title: say("Skor", "Score"), align: "right" },
      { title: say("Hasil LP", "LP return"), align: "right" },
      { title: "Verdict", align: "left", wideOnly: true },
      { title: say("Fee/TVL 24j", "Fee/TVL 24h"), align: "right", wideOnly: true },
      { title: "TVL", align: "right", wideOnly: true },
      { title: say("Alamat pool", "Pool address"), align: "left" }
    ],
    rows: pools.map((assessment) => [
      text(poolTitle(assessment.pool)),
      text(String(assessment.pool.step)),
      text(assessment.score.toFixed(0)),
      netCell(assessment),
      verdictCell(assessment),
      text(percent(assessment.pool.day.feeTvlPct)),
      text(usd(assessment.pool.tvl)),
      { copy: assessment.pool.address }
    ])
  },
  ...(focus === null ? [] : [focus]).map((assessment) =>
    section(
      `${ICON.best} ${focusLabel({ focus, pools })}: ${assessment.pool.name}, ${say("fee/TVL 24 jam", "fee/TVL 24h")} ${percent(assessment.pool.day.feeTvlPct)}`,
      poolDetail(assessment, generatedAt),
      false
    )
  )
]

export const tokenDocument = (report: TokenReport): Document => ({
  title: text(report.token === null ? `${ICON.token} ${say("Laporan token", "Token report")}` : `${ICON.token} ${report.token.symbol} (${report.token.name})`),
  blocks: [
    ...conclusion(report),
    section(`${ICON.token} Token`, [tokenFacts(report)]),
    section(`${ICON.safety} ${say("Keamanan kontrak", "Contract safety")}`, [safetyFacts(report.facts), warnings(report)]),
    section(`${ICON.kol} ${say("KOL dan top trader", "KOLs and top traders")}`, whenOk(report.labels, labelBlocks)),
    section(`${ICON.smart} ${say("LP di", "LPs in")} ${report.focus?.pool.name ?? "pool"}`, whenOk(report.lps, lpBlocks), false),
    section(`${ICON.holders} ${say("Holder", "Holders")}`, whenOk(report.holders, holderBlocks), false),
    ...(report.pools.length === 0 ? [] : [section(`${ICON.pool} Pool Meteora DLMM`, poolBlocks(report))])
  ],
  links: tokenLinks(report.mint),
  footnote: tell(ESTIMATE_NOTE)
})
