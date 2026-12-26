import { afterEach, expect, test } from "bun:test"
import { observe, sumBySide, type Trade, tradeMarketCap, tradePrice } from "../../src/domain/Trade.ts"
import { traderName } from "../../src/report/trades.ts"
import { sponsoredTrader } from "../../src/solana/Transactions.ts"
import type { Address } from "@solana/addresses"
import { elapsed } from "../../src/report/format.ts"
import { setLanguage } from "../../src/report/language.ts"
import { readTopTraders, readTrades, toTopTraders, toTrader, toTrades } from "../../src/wallets/jupiterTrades.ts"

const identity = { label: null, categoryId: null, usernames: {}, tags: [] }
const named = (site: string, username: string) => ({ ...identity, usernames: { [site]: { username } } })
const wire = (actionId: string, type: string, usdVolume = 10, traderAddress = "wallet") =>
  ({ actionId, type, traderAddress, txHash: `tx-${actionId}`, usdVolume, amount: 5, timestamp: "2026-12-26T07:00:00.000Z" })
const trade = (id: string, tradedAt: number): Trade =>
  ({ id, side: "sell", trader: toTrader("wallet", ["whale"], null), valueUsd: 1, amount: 1, tradedAt, signature: id })

const noTraders = async () => []
const FOMO = "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51"

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  setLanguage("id")
})

test("KOL wajib punya akun X, dan bursa tidak pernah dianggap KOL", () => {
  expect(toTrader("a", ["influencer"], named("pump", "acak123"))).toMatchObject({ name: "acak123", twitter: null, kinds: [] })
  expect(toTrader("a", ["influencer"], named("twitter", "orang"))).toMatchObject({ name: "orang", twitter: "orang", kinds: ["kol"] })
  expect(toTrader("a", ["influencer"], { ...named("twitter", "x"), label: "BINANCE", categoryId: "CEX" }).kinds).toEqual(["exchange"])
})

test("satu wallet bisa masuk beberapa golongan", () => {
  expect(toTrader("a", ["whale"], { ...identity, tags: ["topPnl", "whale", "smartMoney"] }).kinds).toEqual(["smart-money", "whale", "top-trader"])
})

test("hanya beli dan jual yang dibaca, lalu dijumlahkan per sisi", () => {
  const trades = toTrades([wire("1", "buy", 10), wire("2", "sell", 4), wire("3", "add"), wire("4", "sell", 3)], () => null)
  expect(trades.map(({ id }) => id)).toEqual(["1", "2", "4"])
  expect(sumBySide(trades)).toEqual({ buy: 10, sell: 7 })
})

test("harga dan market cap memakai harga saat trade terjadi, bukan harga sekarang", () => {
  expect(tradePrice({ amount: 4, valueUsd: 10 })).toBe(2.5)
  expect(tradeMarketCap({ amount: 4, valueUsd: 10 }, 1_000)).toBe(2_500)
  expect(tradeMarketCap({ amount: 4, valueUsd: 10 }, null)).toBeNull()
  expect(tradeMarketCap({ amount: 0, valueUsd: 10 }, 1_000)).toBeNull()
})

test("alert hanya untuk trade yang muncul setelah pemantauan dimulai, masing-masing sekali", () => {
  const start = observe(null, "a", [trade("1", 100)])
  expect(start.fresh).toEqual([])
  const next = observe(start.watch, "a", [trade("2", 110), trade("1", 100), trade("terlambat", 90)])
  expect(next.fresh.map(({ id }) => id)).toEqual(["2"])
  expect(observe(next.watch, "a", [trade("2", 110)]).fresh).toEqual([])
  expect(observe(next.watch, "b", [trade("3", 120)]).fresh).toEqual([])
})

test("trade pertama setelah daftar kosong tetap diberi alert", () => {
  expect(observe(observe(null, "a", []).watch, "a", [trade("1", 100)]).fresh).toHaveLength(1)
})

test("porsi terjual paling banyak 100%, dan kosong bila tokennya tidak dibeli", () => {
  const pnl = { totalPnl: 5, totalPnlPercentage: 1, boughtValue: 1, soldValue: 1 }
  const sold = (boughtAmount: number, soldAmount: number) => toTopTraders([["a", { ...pnl, boughtAmount, soldAmount }]], () => null)[0]?.soldPct
  expect(sold(100, 25)).toBe(25)
  expect(sold(100, 140)).toBe(100)
  expect(sold(0, 10)).toBeNull()
})

test("trade tetap tampil saat identitas gagal dibaca, dan filter KOL membuang yang tanpa akun X", async () => {
  const requested: Array<URL> = []
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input)
    requested.push(url)
    return url.pathname.includes("/txs/")
      ? Response.json({ txs: [{ ...wire("1", "buy", 900, "gagal"), walletCategories: ["whale", "influencer"] }] })
      : new Response(null, { status: 500 })
  }) as unknown as typeof fetch
  const { signal } = new AbortController()
  expect((await readTrades("mint", { kinds: ["whale"], minUsd: 500 }, noTraders, signal)).map(({ id }) => id)).toEqual(["1"])
  expect(requested[0]?.searchParams.get("categories")).toBe("whale")
  expect(requested[0]?.searchParams.get("minUsdVolume")).toBe("500")
  expect(await readTrades("mint", { kinds: ["kol"], minUsd: 0 }, noTraders, signal)).toEqual([])
})

const serveFomoTrade = (id: string) => {
  globalThis.fetch = (async (input: string) =>
    Response.json(String(input).includes("/txs/")
      ? { txs: [{ ...wire(id, "buy", 900, FOMO), walletCategories: ["whale", "topPnl"] }] }
      : { identities: { asli: named("twitter", "orang") } })) as unknown as typeof fetch
}

test("trade yang gasnya dibayar FOMO memakai alamat dan golongan trader aslinya", async () => {
  serveFomoTrade("fomo-1")
  const asked: Array<ReadonlyArray<string>> = []
  const find = async (signatures: ReadonlyArray<string>) => {
    asked.push(signatures)
    return signatures.map((signature) => ({ signature, trader: "asli" }))
  }
  const { signal } = new AbortController()
  const read = () => readTrades("mint", { kinds: [], minUsd: 0 }, find, signal)
  expect((await read())[0]?.trader).toEqual({ address: "asli", name: "orang", twitter: "orang", kinds: [] })
  await read()
  expect(asked).toEqual([["tx-fomo-1"]])
  expect(await readTrades("mint", { kinds: ["whale"], minUsd: 0 }, find, signal)).toEqual([])
})

test("trader asli yang gagal dibaca tidak menahan trade, tidak dianggap whale, dan dicoba lagi", async () => {
  serveFomoTrade("fomo-2")
  const { signal } = new AbortController()
  const [shown] = await readTrades("mint", { kinds: [], minUsd: 0 }, async () => { throw new Error("RPC mati") }, signal)
  expect(shown?.trader.kinds).toEqual([])
  expect(shown === undefined ? null : traderName(shown.trader)).toBe("Pengguna FOMO")
  const [retried] = await readTrades("mint", { kinds: [], minUsd: 0 }, async () => [{ signature: "tx-fomo-2", trader: "asli" }], signal)
  expect(retried?.trader.address).toBe("asli")
})

test("pembacaan yang gagal sebagian tetap memakai trader yang sudah ketemu", async () => {
  globalThis.fetch = (async (input: string) =>
    Response.json(String(input).includes("/txs/") ? { txs: Array.from({ length: 12 }, (_, i) => wire(`banyak-${i}`, "buy", 1, FOMO)) } : { identities: {} })) as unknown as typeof fetch
  const find = async (signatures: ReadonlyArray<string>) => {
    if (signatures.includes("tx-banyak-0")) throw new Error("lambat")
    return signatures.map((signature) => ({ signature, trader: "asli" }))
  }
  const trades = await readTrades("mint", { kinds: [], minUsd: 0 }, find, new AbortController().signal)
  expect(trades).toHaveLength(12)
  expect(trades.at(0)?.trader.address).toBe(FOMO)
  expect(trades.at(-1)?.trader.address).toBe("asli")
})

test("trader asli adalah satu-satunya penanda tangan lain yang saldo tokennya berubah", () => {
  const key = (pubkey: string, signer = true) => ({ pubkey: pubkey as Address, signer })
  const held = (owner: string, amount: string) => ({ owner, mint: "m", uiTokenAmount: { amount } })
  const read = (accountKeys: ReadonlyArray<ReturnType<typeof key>>, pre: ReadonlyArray<ReturnType<typeof held>>, post: ReadonlyArray<ReturnType<typeof held>>) =>
    sponsoredTrader({ transaction: { message: { accountKeys } }, meta: { preTokenBalances: pre, postTokenBalances: post } })
  const keys = [key("gas"), key("asli"), key("diam"), key("pool", false)]
  // Akun token yang ditutup setelah menjual hanya ada di saldo sebelum transaksi.
  expect(read(keys, [held("asli", "5"), held("diam", "7"), held("pool", "1")], [held("diam", "7"), held("pool", "6")])).toBe("asli" as Address)
  expect(read(keys, [held("gas", "5")], [held("gas", "9")])).toBeNull()
  expect(read(keys, [], [held("asli", "5"), held("diam", "7")])).toBeNull()
})

test("top trader diurutkan dari untung terbesar dan yang rugi maupun pembayar gas tidak masuk", async () => {
  const pnl = (totalPnl: number) => ({ totalPnl, totalPnlPercentage: 1, boughtValue: 1, soldValue: 1, boughtAmount: 1, soldAmount: 1 })
  globalThis.fetch = (async (input: string) =>
    Response.json(input.includes("top-pnl") ? { holderPnl: { kecil: pnl(1), rugi: pnl(-5), besar: pnl(9), [FOMO]: pnl(99) } } : { identities: {} })) as unknown as typeof fetch
  expect((await readTopTraders("mint", new AbortController().signal)).map(({ trader }) => trader.address)).toEqual(["besar", "kecil"])
})

test("waktu berlalu memakai satuan terbesar yang utuh", () => {
  expect(elapsed(0, 59_000)).toBe("59 dtk")
  expect(elapsed(0, 120_000)).toBe("2 mnt")
  expect(elapsed(0, 2 * 86_400_000)).toBe("2 hari")
  expect(elapsed(5_000, 0)).toBe("0 dtk")
  setLanguage("en")
  expect(elapsed(0, 3 * 3_600_000)).toBe("3h")
})
