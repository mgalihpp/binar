import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Ref } from "effect"
import { makeRuleFile } from "../../src/alerts/ruleFile.ts"
import { type AlertRule, defaultRule, MAX_RULES, parseRule, parseRules } from "../../src/domain/TradeAlert.ts"
import { walletSize } from "../../src/domain/WalletSize.ts"
import { AlertSwitch, makeTradeAlertCheck } from "../../src/telegram/bot.ts"
import { MUTE_ACTION } from "../../src/telegram/messages.ts"
import { type RichMessage, TelegramApi } from "../../src/telegram/TelegramApi.ts"

const mintOf = (n: number) => `${"1".repeat(40)}${String(n).padStart(2, "1").replaceAll("0", "z")}`
const MINT = mintOf(11)
const rule = (change: Partial<AlertRule> = {}): AlertRule => ({ ...defaultRule({ mint: MINT, symbol: "TOK", icon: "" }), ...change })

const realFetch = globalThis.fetch
let folder = ""
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "tideonix-")) })
afterEach(() => {
  globalThis.fetch = realFetch
  rmSync(folder, { recursive: true, force: true })
})

test("aturan yang tidak sah ditolak, isian asing dibuang", () => {
  expect(parseRule(rule())).toEqual(rule())
  expect(parseRule({ ...rule(), kinds: ["whale", "asing"], extra: 1 })).toEqual(rule({ kinds: ["whale"] }))
  for (const broken of [null, "x", { ...rule(), mint: "../rahasia" }, { ...rule(), sides: [] }, { ...rule(), kinds: ["asing"] }, { ...rule(), minUsd: 0 }, { ...rule(), minUsd: "5" }]) {
    expect(parseRule(broken)).toBeNull()
  }
  expect(parseRules("rusak")).toEqual([])
})

test("aturan tersimpan di file, diperbarui di tempat, dan bisa dihapus", async () => {
  const file = makeRuleFile(join(folder, "dalam", "alerts.json"))
  expect(await Effect.runPromise(file.read)).toEqual([])
  await Effect.runPromise(file.save(rule()))
  await Effect.runPromise(file.save(rule({ mint: mintOf(22) })))
  await Effect.runPromise(file.save(rule({ minUsd: 9 })))
  expect((await Effect.runPromise(file.read)).map(({ mint, minUsd }) => [mint, minUsd])).toEqual([[mintOf(22), 500], [MINT, 9]])
  expect(await Effect.runPromise(file.remove(MINT))).toHaveLength(1)
})

test("batas jumlah alert hanya menolak token baru", async () => {
  const file = makeRuleFile(join(folder, "alerts.json"))
  for (let i = 1; i <= MAX_RULES; i++) await Effect.runPromise(file.save(rule({ mint: mintOf(20 + i) })))
  expect((await Effect.runPromiseExit(file.save(rule({ mint: mintOf(99) }))))._tag).toBe("Failure")
  expect(await Effect.runPromise(file.save(rule({ mint: mintOf(21), minUsd: 7 })))).toHaveLength(MAX_RULES)
})

test("golongan trader biasa ikut tersimpan, dan aturan baru tidak menyalakannya sendiri", async () => {
  const file = makeRuleFile(join(folder, "biasa.json"))
  await Effect.runPromise(file.save(rule({ kinds: ["regular"] })))
  expect((await Effect.runPromise(file.read))[0]?.kinds).toEqual(["regular"])
  expect(rule().kinds).not.toContain("regular")
})

test("file yang rusak tidak ditimpa", async () => {
  const path = join(folder, "alerts.json")
  writeFileSync(path, "{rusak")
  const file = makeRuleFile(path)
  expect((await Effect.runPromiseExit(file.save(rule())))._tag).toBe("Failure")
  expect(readFileSync(path, "utf8")).toBe("{rusak")
})

test("bot mengirim trade baru yang cocok saja, dan diam selama alert dimatikan", async () => {
  let trades: ReadonlyArray<object> = []
  let isRpcDown = true
  const trade = (actionId: string, type: string, second: number) => ({
    actionId, type, traderAddress: "paus<b>", txHash: `tx-${actionId}`, usdVolume: 1200, amount: 5,
    timestamp: new Date(1_000_000 + second * 1000).toISOString(), walletCategories: ["whale"]
  })
  globalThis.fetch = (async (input: string) => Response.json(String(input).includes("/txs/") ? { txs: trades } : { identities: {} })) as unknown as typeof fetch

  const sent: Array<RichMessage> = []
  const unused = Effect.die("tidak dipakai di tes ini")
  const telegram = TelegramApi.of({
    chatId: 1, updates: () => unused, showTyping: unused, answerCallback: () => unused, setCommands: () => unused,
    send: (message) => Effect.sync(() => void sent.push(message))
  })
  await Effect.runPromise(Effect.gen(function*() {
    const isOn = yield* Ref.make(true)
    const check = makeTradeAlertCheck({ read: Effect.succeed([rule({ sides: ["sell"] })]) }, async (_, signatures) => {
      if (isRpcDown) throw new Error("RPC mati")
      return signatures.map((signature) => ({ signature, buyer: "paus<b>", seller: "paus<b>" }))
    }, async () => 1_000).pipe(
      Effect.provideService(TelegramApi, telegram),
      Effect.provideService(AlertSwitch, isOn)
    )
    trades = [trade("lama", "sell", 1)]
    yield* check
    // Trade lama yang pemiliknya baru terbaca belakangan bukan kabar baru.
    isRpcDown = false
    yield* check
    trades = [trade("beli", "buy", 3), trade("jual", "sell", 2), ...trades]
    yield* check
    yield* check
    expect(sent).toHaveLength(1)

    yield* Ref.set(isOn, false)
    trades = [trade("saat-mati", "sell", 4), ...trades]
    yield* check
    yield* Ref.set(isOn, true)
    yield* check
    expect(sent).toHaveLength(1)
  }))
  expect(sent[0]?.html).toContain("tx-jual")
  expect(sent[0]?.html).toContain("MC $240K · $240")
  expect(sent[0]?.html).not.toContain("tx-beli")
  expect(JSON.stringify(sent[0]?.keyboard)).toContain(`${MUTE_ACTION}${MINT}`)
})

test("ukuran wallet mengikuti nilai semua asetnya", () => {
  expect([0, 999, 1_000, 10_000, 49_999, 50_000].map(walletSize)).toEqual(["shell", "shell", "fish", "dolphin", "dolphin", "whale"])
})
