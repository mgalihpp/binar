import { address } from "@solana/addresses"
import { afterEach, expect, test, beforeEach } from "bun:test"
import { type FindTraders, isInGroup, observe, positionFromTrades, sumBySide, type Trade, tradeMarketCap, tradePrice, type WatchedGroup } from "../../src/domain/Trade.ts"
import { traderName } from "../../src/report/trades.ts"
import { tradeOwners } from "../../src/solana/Transactions.ts"
import type { Address } from "@solana/addresses"
import { elapsed } from "../../src/report/format.ts"
import { setLanguage } from "../../src/report/language.ts"
import { jupiterPace, makePace } from "../../src/wallets/jupiterPace.ts"
import { readTopTraders, readTrades, isSearchDone, readWalletTrades, scanGroup, toTopTraders, toTrader, toTrades } from "../../src/wallets/jupiterTrades.ts"
import { resetOwnLabels, setOwnLabels } from "../../src/wallets/ownLabels.ts"

const identity = { label: null, categoryId: null, usernames: {}, tags: [] }
const named = (site: string, username: string) => ({ ...identity, usernames: { [site]: { username } } })
// Harus lebih baru dari batas dua hari, supaya pembacaan pemilik yang gagal masih dicoba lagi.
const recent = new Date().toISOString()
const wire = (actionId: string, type: string, usdVolume = 10, traderAddress = "wallet") =>
  ({ actionId, type, traderAddress, txHash: `tx-${actionId}`, usdVolume, amount: 5, timestamp: recent })
const trade = (id: string, tradedAt: number): Trade =>
  ({ id, side: "sell", trader: toTrader("wallet", ["whale"], null), valueUsd: 1, amount: 1, tradedAt, signature: id, ownership: "confirmed" })

const noTraders = async () => []
const readGroup = async (mint: string, groups: ReadonlyArray<WatchedGroup>, minUsd: number, find: FindTraders, signal: AbortSignal) =>
  (await scanGroup(mint, { groups, minUsd, depth: 60 }, find, signal)).checked.filter(isInGroup(groups))
const ownedBy = (owner: string): FindTraders => async (_, signatures) => signatures.map((signature) => ({ signature, buyer: owner, seller: null }))
const FOMO = "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51"

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
  setLanguage("id")
  resetOwnLabels()
})

beforeEach(() => jupiterPace.reset())

test("permintaan latar menyisakan tempat untuk daftar trade, dan blokir Jupiter menghentikan keduanya", () => {
  let now = 0
  const pace = makePace(() => now)
  let background = 0
  for (; now < 9_900; now += 100) background += pace.take("background") ? 1 : 0
  expect(background).toBe(40)
  expect(Array.from({ length: 6 }, () => pace.take("shown"))).toEqual([true, true, true, true, true, false])
  now = 60_000
  pace.block()
  now += 4_999
  expect(pace.take("shown")).toBe(false)
  now += 1
  expect([pace.take("shown"), pace.take("background")]).toEqual([true, false])
  now += 10_000
  expect(pace.take("background")).toBe(true)
})

test("KOL wajib punya akun X, dan bursa tidak pernah dianggap KOL", () => {
  expect(toTrader("a", ["influencer"], named("pump", "acak123"))).toMatchObject({ name: "acak123", twitter: null, kinds: [] })
  expect(toTrader("a", ["influencer"], named("twitter", "orang"))).toMatchObject({ name: "orang", twitter: "orang", kinds: ["kol"] })
  expect(toTrader("a", ["influencer"], { ...named("twitter", "x"), label: "BINANCE", categoryId: "CEX" }).kinds).toEqual(["exchange"])
})

test("catatan sendiri menandai KOL meski Jupiter tidak menautkan akun X", () => {
  setOwnLabels([{ address: address("CNudZYFgpbT26fidsiNrWfHeGTBMMeVWqruZXsEkcUPc"), name: "gake2", kind: "kol", twitter: null, avatar: null, emoji: "🎢", source: "own notes" }])
  expect(toTrader("CNudZYFgpbT26fidsiNrWfHeGTBMMeVWqruZXsEkcUPc", ["influencer"], named("pump", "acak123"))).toMatchObject({ name: "gake2", kinds: ["kol"], emoji: "🎢" })
  expect(traderName(toTrader("CNudZYFgpbT26fidsiNrWfHeGTBMMeVWqruZXsEkcUPc", [], null))).toBe("gake2")
})

test("nama catatan sendiri tampil, bukan handle X", () => {
  expect(traderName({ address: "a", name: "west", twitter: "ratwizardx", kinds: ["kol"] })).toBe("west")
  expect(traderName({ address: "a", name: "orang", twitter: "orang", kinds: ["kol"] })).toBe("@orang")
})

test("satu wallet bisa masuk beberapa golongan", () => {
  expect(toTrader("a", ["whale"], { ...identity, tags: ["topPnl", "whale", "smartMoney"] }).kinds).toEqual(["smart-money", "whale", "top-trader"])
})

test("hanya beli dan jual yang dibaca, lalu dijumlahkan per sisi", () => {
  const trades = toTrades([wire("1", "buy", 10), wire("2", "sell", 4), wire("3", "add"), wire("4", "sell", 3)].map((tx) => ({ tx, ownership: "confirmed" })), () => null)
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
  expect((await readTrades("mint", ownedBy("gagal"), signal)).map(({ id }) => id)).toEqual(["1"])
  // Golongannya belum pasti selama identitasnya gagal dibaca, jadi dihitung masih diperiksa.
  requested.length = 0
  expect(await scanGroup("mint", { groups: ["whale"], minUsd: 500, depth: 60 }, ownedBy("gagal"), signal)).toMatchObject({ checked: [], remaining: 1 })
  expect(requested[0]?.searchParams.get("categories")).toBe("whale")
  expect(requested[0]?.searchParams.get("minUsdVolume")).toBe("500")
  expect(await readGroup("mint", ["kol"], 0, ownedBy("gagal"), signal)).toEqual([])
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
  const find: FindTraders = async (mint, signatures, signal) => {
    asked.push(signatures)
    return ownedBy("asli")(mint, signatures, signal)
  }
  const { signal } = new AbortController()
  const read = () => readTrades("mint", find, signal)
  expect((await read())[0]?.trader).toEqual({ address: "asli", name: "orang", twitter: "orang", kinds: [] })
  await read()
  expect(asked).toEqual([["tx-fomo-1"]])
  expect(await readGroup("mint", ["whale"], 0, find, signal)).toEqual([])
})

test("trader asli yang gagal dibaca tidak menahan trade, tidak dianggap whale, dan dicoba lagi", async () => {
  serveFomoTrade("fomo-2")
  const { signal } = new AbortController()
  const [shown] = await readTrades("mint", async () => { throw new Error("RPC mati") }, signal)
  expect(shown?.trader.kinds).toEqual([])
  expect(shown === undefined ? null : traderName(shown.trader)).toBe("Pengguna FOMO")
  const [retried] = await readTrades("mint", ownedBy("asli"), signal)
  expect(retried?.trader.address).toBe("asli")
})

test("pembacaan yang gagal sebagian tetap memakai trader yang sudah ketemu", async () => {
  globalThis.fetch = (async (input: string) =>
    Response.json(String(input).includes("/txs/") ? { txs: Array.from({ length: 12 }, (_, i) => wire(`banyak-${i}`, "buy", 1, FOMO)) } : { identities: {} })) as unknown as typeof fetch
  const find: FindTraders = async (mint, signatures, signal) => {
    if (signatures.includes("tx-banyak-1")) throw new Error("lambat")
    return ownedBy("asli")(mint, signatures, signal)
  }
  const trades = await readTrades("mint", find, new AbortController().signal)
  expect(trades).toHaveLength(12)
  expect(trades.at(1)?.trader.address).toBe(FOMO)
  expect(trades.at(-1)?.trader.address).toBe("asli")
})

const RELAY = "4KdsvcEJ2JakGhbZtMFyFZdWbt9unisT5LeCm8FmSJY3" as Address
const BUYER = "3RcjkKQ7wxbHZ8hiBPQFcq9mFRoAJAf5xSpGdScJHPCn" as Address
const OTHER = "5AFrLtvZSGDwRbD6ft2mgQZvv5RVjScfr5arUbV8NPVi"
const POOL = "DBa3YG2Gz8opUP2GbWwrKhGk2Up2V7CYd7wGVy4oAT26"

test("pemilik trade adalah wallet yang saldo tokennya berubah, bukan pembayar gas atau pool", () => {
  const held = (owner: string, amount: string, mint = "m") => ({ owner: owner as Address, mint, uiTokenAmount: { amount } })
  const read = (signers: ReadonlyArray<string>, pre: ReadonlyArray<ReturnType<typeof held>>, post: ReadonlyArray<ReturnType<typeof held>>) =>
    tradeOwners({
      transaction: { message: { accountKeys: [...signers.map((pubkey) => ({ pubkey: pubkey as Address, signer: true })), { pubkey: POOL as Address, signer: false }] } },
      meta: { preTokenBalances: pre, postTokenBalances: post }
    }, "m")
  // Perantara membayar dengan token lain, dan tokennya langsung masuk ke wallet pembeli yang tidak tanda tangan.
  expect(read([RELAY], [held(RELAY, "90", "usdc"), held(POOL, "9")], [held(RELAY, "10", "usdc"), held(POOL, "2"), held(BUYER, "7")])).toEqual({ payer: RELAY, buyer: BUYER, seller: null })
  // Akun token yang ditutup setelah menjual hanya ada di saldo sebelum transaksi.
  expect(read([RELAY, BUYER], [held(BUYER, "5"), held(POOL, "1")], [held(POOL, "6")])).toEqual({ payer: RELAY, buyer: null, seller: BUYER })
  // Pembayar gas yang memungut biaya dalam token yang sama tidak dianggap penjual.
  expect(read([RELAY, BUYER], [held(BUYER, "5"), held(POOL, "1")], [held(RELAY, "1"), held(POOL, "5")]).seller).toBe(BUYER)
  expect(read([RELAY], [held(POOL, "9")], [held(POOL, "2"), held(RELAY, "6"), held(OTHER, "1")]).buyer).toBe(RELAY)
  expect(read([RELAY], [held(POOL, "9")], [held(POOL, "2"), held(BUYER, "4"), held(OTHER, "3")]).buyer).toBeNull()
  // Sisa pembulatan yang mampir ke wallet lain tidak mengaburkan pembelinya.
  expect(read([RELAY], [held(POOL, "9000")], [held(POOL, "2000"), held(OTHER, "1"), held(BUYER, "6999")]).buyer).toBe(BUYER)
  // Begitu juga komisi yang disimpan perantara yang menandatangani.
  expect(read([RELAY], [held(POOL, "9000")], [held(POOL, "2000"), held(RELAY, "70"), held(BUYER, "6930")]).buyer).toBe(BUYER)
})

const NO_RELAYS = { relays: [], signatures: [] }

test("trade lewat perantara mana pun pindah ke penerimanya, dan muncul di riwayat wallet itu", async () => {
  const relayed = { ...wire("relay-1", "buy", 900, RELAY), walletCategories: ["whale"] }
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input)
    if (!url.pathname.includes("/txs/")) return Response.json({ identities: {} })
    return Response.json({ txs: url.searchParams.get("traderAddress") === BUYER ? [] : [relayed, wire("relay-2", "buy", 5, RELAY)] })
  }) as unknown as typeof fetch
  const find: FindTraders = async (_, signatures) => signatures.map((signature) => ({ signature, buyer: signature === "tx-relay-1" ? BUYER : OTHER, seller: null }))
  const { signal } = new AbortController()
  const trades = await readTrades("mint-relay", find, signal)
  expect(trades.map(({ trader }) => [trader.address, trader.kinds])).toEqual([[BUYER, []], [OTHER, []]])
  expect(await readGroup("mint-relay", ["whale"], 0, find, signal)).toEqual([])
  expect((await readWalletTrades("mint-relay", BUYER, { relays: [RELAY], signatures: null }, find, signal)).trades.map(({ id }) => id)).toEqual(["relay-1"])
})

test("wallet yang tidak memegang tokennya sendiri tidak diberi golongan", async () => {
  globalThis.fetch = (async (input: string) =>
    Response.json(String(input).includes("/txs/") ? { txs: [{ ...wire("tanpa-pemilik", "buy", 900, RELAY), walletCategories: ["whale"] }] } : { identities: {} })) as unknown as typeof fetch
  const find: FindTraders = async (_, signatures) => signatures.map((signature) => ({ signature, buyer: null, seller: null }))
  const [shown] = await readTrades("mint-kosong", find, new AbortController().signal)
  expect(shown?.trader).toMatchObject({ address: RELAY, kinds: [] })
})

test("golongan baru diberikan setelah pemilik trade-nya terbukti di Solana", async () => {
  globalThis.fetch = (async (input: string) =>
    Response.json(String(input).includes("/txs/") ? { txs: [{ ...wire("paus", "buy", 900, OTHER), walletCategories: ["whale"] }] } : { identities: {} })) as unknown as typeof fetch
  const { signal } = new AbortController()
  expect((await readTrades("mint-paus", noTraders, signal))[0]).toMatchObject({ ownership: "unread", trader: { kinds: [] } })
  expect(await scanGroup("mint-paus", { groups: ["whale"], minUsd: 0, depth: 60 }, noTraders, signal)).toMatchObject({ checked: [], remaining: 1 })
  expect((await readGroup("mint-paus", ["whale"], 0, ownedBy(OTHER), signal))[0]).toMatchObject({ ownership: "confirmed", trader: { kinds: ["whale"] } })
})

test("whale ditentukan dari total aset pemilik aslinya, bukan dari label Jupiter", async () => {
  const assets: Record<string, number> = { "paus-asli": 61_000, "paus-palsu": 120 }
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input)
    if (url.pathname.includes("/balance/")) {
      const address = url.searchParams.get("address") ?? ""
      return Response.json({ [address]: { balanceValue: assets[address] } })
    }
    if (!url.pathname.includes("/txs/")) return Response.json({ identities: {} })
    const labelled = { ...wire("berlabel", "buy", 900, "paus-palsu"), walletCategories: ["whale"] }
    return Response.json({ txs: url.searchParams.has("categories") ? [labelled] : [wire("tanpa-label", "sell", 68, RELAY), labelled] })
  }) as unknown as typeof fetch
  const find: FindTraders = async (_, signatures) =>
    signatures.map((signature) => (signature === "tx-berlabel" ? { signature, buyer: "paus-palsu", seller: null } : { signature, buyer: null, seller: "paus-asli" }))
  const found = await readGroup("mint-aset", ["whale"], 0, find, new AbortController().signal)
  expect(found.map(({ trader }) => [trader.address, trader.kinds])).toEqual([["paus-asli", ["whale"]]])
  expect((await readGroup("mint-aset", ["regular"], 0, find, new AbortController().signal)).map(({ trader }) => trader.address)).toEqual(["paus-palsu"])
})

test("wallet yang total asetnya ditolak Jupiter tetap dihitung belum diperiksa, bukan dianggap bukan whale", async () => {
  let isBusy = true
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input)
    if (url.pathname.includes("/balance/")) return isBusy ? new Response(null, { status: 429 }) : Response.json({ "paus-sibuk": { balanceValue: 61_000 } })
    return Response.json(url.pathname.includes("/txs/") ? { txs: [wire("sibuk", "buy", 59, "paus-sibuk")] } : { identities: {} })
  }) as unknown as typeof fetch
  const scan = () => scanGroup("mint-sibuk", { groups: ["whale", "regular"], minUsd: 0, depth: 60 }, ownedBy("paus-sibuk"), new AbortController().signal)
  expect(await scan()).toMatchObject({ checked: [], remaining: 1 })
  isBusy = false
  jupiterPace.reset()
  await scan()
  await Bun.sleep(100)
  expect((await scan()).checked[0]?.trader.kinds).toEqual(["whale"])
})

test("wallet yang tidak bisa dihitung Jupiter tidak menahan pemeriksaan dan tidak dicap trader biasa", async () => {
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input)
    if (url.pathname.includes("/balance/")) return new Response(null, { status: 500 })
    return Response.json(url.pathname.includes("/txs/") ? { txs: [wire("rusak", "buy", 59, "wallet-rusak")] } : { identities: {} })
  }) as unknown as typeof fetch
  expect(await scanGroup("mint-rusak", { groups: ["whale", "regular"], minUsd: 0, depth: 60 }, ownedBy("wallet-rusak"), new AbortController().signal))
    .toMatchObject({ checked: [], remaining: 0, unsized: 1 })
})

test("pencarian golongan baru selesai setelah semua trade lama diambil dan diperiksa", async () => {
  const startedAt = 1_000_000
  const isDone = (hasMore: boolean, oldestPendingAt: number | null, after = 5_000) => isSearchDone({ hasMore, oldestPendingAt }, startedAt, startedAt + after)
  expect([isDone(true, null), isDone(false, startedAt - 1)]).toEqual([false, false])
  // Trade yang baru masuk tidak ditunggu, dan pencarian yang macet tetap berakhir.
  expect([isDone(false, null), isDone(false, startedAt + 1), isDone(true, startedAt - 1, 3 * 60_000)]).toEqual([true, true, true])

  globalThis.fetch = (async (input: string) => {
    const url = new URL(input)
    if (!url.pathname.includes("/txs/")) return Response.json({ identities: {} })
    const from = Number(url.searchParams.get("cursor") ?? 400)
    const txs = Array.from({ length: 30 }, (_, i) => ({ ...wire(`s-${from - i}`, "buy", 1, OTHER), timestamp: new Date((from - i) * 1000).toISOString() }))
    return Response.json({ txs: url.searchParams.has("categories") ? [] : txs, nextCursor: String(from - 30) })
  }) as unknown as typeof fetch
  const scan = () => scanGroup("mint-bertahap", { groups: ["smart-money"], minUsd: 0, depth: 240 }, ownedBy(OTHER), new AbortController().signal)
  expect(await scan()).toMatchObject({ depth: 150, hasMore: true })
  expect(await scan()).toMatchObject({ depth: 240, hasMore: false })
})

test("riwayat trade dibaca per halaman, trade baru disambung tanpa celah, dan yang terpotong tidak dianggap lengkap", async () => {
  let total = 70
  const at = (n: number) => ({ ...wire(`h-${n}`, "buy", 1, OTHER), timestamp: new Date(n * 1000).toISOString() })
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input)
    if (!url.pathname.includes("/txs/")) return Response.json({ identities: {} })
    const from = Number(url.searchParams.get("cursor") ?? total)
    const txs = Array.from({ length: Math.min(30, from) }, (_, i) => at(from - i))
    return Response.json({ txs, ...(from > 30 ? { nextCursor: String(from - 30) } : {}) })
  }) as unknown as typeof fetch
  const read = () => readWalletTrades("mint-panjang", OTHER, NO_RELAYS, ownedBy(OTHER), new AbortController().signal)
  const early = await read()
  expect([early.trades.length, early.isComplete, early.isReading]).toEqual([60, false, true])
  const first = await read()
  expect([first.trades.length, first.isComplete, first.isReading, first.isTooLong]).toEqual([70, true, false, false])
  total = 135
  const second = await read()
  expect([second.trades.length, new Set(second.trades.map(({ id }) => id)).size, second.isComplete]).toEqual([135, 135, true])
  total = 160
  const third = await read()
  expect([third.trades.length, third.trades[0]?.id, third.isComplete, third.isTooLong]).toEqual([150, "h-160", false, true])
})

test("trader biasa tidak mencakup golongan lain, bursa, atau trade yang pemiliknya belum pasti", () => {
  const isRegular = (kinds: Trade["trader"]["kinds"], ownership: Trade["ownership"] = "confirmed") =>
    isInGroup(["regular"])({ ownership, trader: { address: "a", name: null, twitter: null, kinds } })
  expect([isRegular([]), isRegular(["top-trader"])]).toEqual([true, true])
  expect([isRegular(["whale"]), isRegular(["kol"]), isRegular(["smart-money"]), isRegular(["exchange"]), isRegular([], "unknown")]).toEqual([false, false, false, false, false])
})

test("untung rugi dihitung dari trade hanya bila cocok dengan sisa tokennya", () => {
  const buy = { side: "buy", amount: 100, valueUsd: 50 } as const
  const sell = { side: "sell", amount: 40, valueUsd: 40 } as const
  expect(positionFromTrades([buy, sell], 60, .25)).toEqual({
    buys: 1, sells: 1, boughtUsd: 50, soldUsd: 40, averageCostUsd: .5, realizedUsd: 20, unrealizedUsd: -15, totalUsd: 5, totalPct: 10, isEstimate: false
  })
  expect(positionFromTrades([buy, sell], 61, .25)?.isEstimate).toBe(true)
  expect(positionFromTrades([buy, sell], 500, .25)).toBeNull()
  expect(positionFromTrades([sell], 0, .25)).toBeNull()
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

test("wallet pertama tidak antre satu per satu, dan riwayat lama mengalah pada total aset", () => {
  let now = 0
  const pace = makePace(() => now)
  expect(Array.from({ length: 25 }, () => pace.take("background")).filter(Boolean)).toHaveLength(16)
  now = 3_000
  expect(Array.from({ length: 10 }, () => pace.take("later")).filter(Boolean)).toHaveLength(9)
  expect(pace.take("background")).toBe(true)
})

test("trade lama yang tidak tersimpan di RPC dinyatakan tidak pasti dan tidak diminta terus, sedangkan yang baru dicoba lagi", async () => {
  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
  globalThis.fetch = (async (input: string) =>
    Response.json(String(input).includes("/txs/")
      ? { txs: [{ ...wire("baru", "buy"), timestamp: daysAgo(0) }, ...Array.from({ length: 9 }, (_, i) => ({ ...wire(`lama-${i}`, "buy"), timestamp: daysAgo(100 + i) }))] }
      : { identities: {} })) as unknown as typeof fetch
  const asked: Array<string> = []
  const find: FindTraders = async (_, signatures) => {
    asked.push(...signatures)
    return []
  }
  const read = () => readWalletTrades("mint-arsip", "wallet", NO_RELAYS, find, new AbortController().signal)
  await read()
  asked.length = 0
  const { trades } = await read()
  expect(asked).toEqual(["tx-baru"])
  expect(trades.map(({ ownership }) => ownership)).toEqual(["unread", ...Array(9).fill("unknown")])
})

test("trade perantara untuk orang lain tidak diperiksa, dan perantara yang gagal dibaca tidak menahan trade wallet itu", async () => {
  let isDown = false
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input)
    if (!url.pathname.includes("/txs/")) return Response.json({ identities: {} })
    if (url.searchParams.get("traderAddress") === BUYER) return Response.json({ txs: [wire("sendiri", "buy", 5, BUYER)] })
    return isDown ? new Response("", { status: 500 }) : Response.json({ txs: ["untukku", "orang-1", "orang-2"].map((id) => wire(id, "buy", 5, RELAY)) })
  }) as unknown as typeof fetch
  const asked: Array<string> = []
  const find: FindTraders = async (_, signatures) => {
    asked.push(...signatures)
    return signatures.map((signature) => ({ signature, buyer: BUYER, seller: null }))
  }
  const read = (mint: string) => readWalletTrades(mint, BUYER, { relays: [RELAY], signatures: ["tx-sendiri", "tx-untukku"] }, find, new AbortController().signal)
  const { isReading, trades } = await read("mint-hemat")
  expect([asked.toSorted(), trades.length, isReading]).toEqual([["tx-sendiri", "tx-untukku"], 2, false])
  isDown = true
  const partial = await read("mint-gagal")
  expect([partial.trades.length, partial.isReading]).toEqual([1, true])
})

test("trade tampil lebih dulu bila pemeriksaan pemiliknya lama", async () => {
  globalThis.fetch = (async (input: string) =>
    Response.json(String(input).includes("/txs/") ? { txs: [wire("lambat", "buy", 5, BUYER)] } : { identities: {} })) as unknown as typeof fetch
  const slow: FindTraders = async (_, signatures) => {
    await Bun.sleep(400)
    return signatures.map((signature) => ({ signature, buyer: BUYER, seller: null }))
  }
  const read = () => readWalletTrades("mint-lambat", BUYER, NO_RELAYS, slow, new AbortController().signal)
  const early = await read()
  expect([early.trades[0]?.ownership, early.isReading]).toEqual(["unread", true])
  await Bun.sleep(300)
  const later = await read()
  expect([later.trades[0]?.ownership, later.isReading]).toEqual(["confirmed", false])
})
