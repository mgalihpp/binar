import { expect, test } from "bun:test"
import { assessPool } from "../../src/domain/Assessment.ts"
import type { ScreenResult } from "../../src/domain/Report.ts"
import type { Block, Document } from "../../src/report/Document.ts"
import { compact, percent, price, usd } from "../../src/report/format.ts"
import { screenDocument } from "../../src/report/screenDocument.ts"
import { toTelegramHtml } from "../../src/report/telegramHtml.ts"
import { toTerminal } from "../../src/report/terminal.ts"
import { radarMessage, screenMessage } from "../../src/telegram/messages.ts"
import { capturedAt, pools } from "./fixtures.ts"

const verification = { kind: "verified", slot: 1, priceGapPct: 0 } as const
const assessed = Object.values(pools).map((pool) => assessPool({ pool, mints: [], verification, now: capturedAt }))
const result: ScreenResult = {
  generatedAt: capturedAt,
  filter: { minTvl: 0, minVolume: 0 },
  scanned: 12,
  matched: 12,
  pools: [...assessed, ...assessed, ...assessed, ...assessed]
}

test("format angka", () => {
  expect([999, 999_999, 1_234_567, 0.5].map(compact)).toEqual(["999", "1M", "1.23M", "0.5"])
  expect(usd(-1500)).toBe("-$1.5K")
  expect(price(0.000002631)).toBe("0.0₅2631")
  expect(price(0.0123)).toBe("0.0123")
  expect(price(0)).toBe("tidak tersedia")
  expect(percent(0.0036)).toBe("0.0036%")
})

test("satu pesan Telegram tidak melewati batas 500 blok dan 32768 karakter", () => {
  const radar = {
    generatedAt: capturedAt,
    scanned: 12,
    hits: result.pools.map((assessment) => ({
      assessment,
      pulse: assessment.pool.day,
      signals: [{ kind: "volume-spike", ratio: 4 }] as const
    }))
  }
  for (const { html } of [screenMessage(result), radarMessage(radar)]) {
    expect(html.match(/<(tr|p|li|details|table|ul|h2|footer)\b/g)?.length ?? 0).toBeLessThan(500)
    expect(html.replace(/<[^>]+>/g, "").length).toBeLessThan(32_768)
  }
})

test("tombol Telegram tidak melebihi 64 byte", () => {
  const data = screenMessage(result, 1).keyboard.flat().flatMap((button) => ("callback_data" in button ? [button.callback_data] : []))
  expect(data).toContain("screen:0")
  expect(data).toContain("screen:2")
  expect(Math.max(...data.map((value) => Buffer.byteLength(value)))).toBeLessThanOrEqual(64)
})

const hostile: Document = {
  title: { text: `<b>&"\u001b[31m` },
  blocks: [{ kind: "text", content: { text: "</p><script>" } }],
  links: [],
  footnote: ""
}

test("nama token tidak bisa menyisipkan HTML atau kode terminal", () => {
  expect(toTelegramHtml(hostile)).toContain("&lt;/p&gt;&lt;script&gt;")
  expect(toTelegramHtml(hostile)).toContain("&lt;b&gt;&amp;&quot;")
  expect(toTerminal(hostile, { width: 80, hasColor: false })).not.toContain("\u001b")
})

const copies = (blocks: ReadonlyArray<Block>): ReadonlyArray<string> =>
  blocks.flatMap((block) => {
    if (block.kind === "table") return block.rows.flat().flatMap((cell) => ("copy" in cell ? [cell.copy] : []))
    if (block.kind === "facts") return block.facts.flatMap(([, value]) => ("copy" in value ? [value.copy] : []))
    return block.kind === "section" ? copies(block.blocks) : []
  })

test("alamat utuh selalu tercetak, di terminal lebar maupun sempit", () => {
  const document = screenDocument(result, { limit: 3, showsDetail: true })
  for (const width of [60, 100, 200]) {
    const output = toTerminal(document, { width, hasColor: false })
    expect(copies(document.blocks).every((address) => output.includes(address))).toBe(true)
  }
  const html = toTelegramHtml(document)
  expect(copies(document.blocks).every((address) => html.includes(`text="${address}"`) || html.includes(address))).toBe(true)
})
