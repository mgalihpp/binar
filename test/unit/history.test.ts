import { address } from "@solana/addresses"
import { afterEach, beforeEach, expect, test } from "bun:test"
import type { FindTraders } from "../../src/domain/Trade.ts"
import { addLiveTrade, readEntrants } from "../../src/wallets/jupiterHistory.ts"
import { jupiterPace } from "../../src/wallets/jupiterPace.ts"
import { resetOwnLabels, setOwnLabels } from "../../src/wallets/ownLabels.ts"

/** Belum lama, karena pemilik trade yang sudah lama memang tidak bisa diperiksa. */
const START = Date.now() - 86_400_000
const realFetch = globalThis.fetch
const realNow = Date.now
beforeEach(() => jupiterPace.reset())
afterEach(() => {
  globalThis.fetch = realFetch
  Date.now = realNow
  resetOwnLabels()
})

interface Row { readonly minute: number; readonly wallet: string; readonly type?: string }

/** Meniru Jupiter: menyaring golongan, dua arah, dan 30 trade per halaman. */
const serve = (rows: () => ReadonlyArray<Row>, category = "influencer") => {
  const asked: Array<URL> = []
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input)
    if (!url.pathname.includes("/txs/")) {
      const addresses = (url.searchParams.get("addresses") ?? "").split(",")
      return Response.json({ identities: Object.fromEntries(addresses.map((address) => [address, { label: null, categoryId: null, usernames: { twitter: { username: address } }, tags: [] }])) })
    }
    asked.push(url)
    if (url.searchParams.get("categories") !== category) return Response.json({ txs: [] })
    const sorted = [...rows()].sort((a, b) => url.searchParams.get("dir") === "asc" ? a.minute - b.minute : b.minute - a.minute)
    const from = Number(url.searchParams.get("cursor") ?? 0)
    return Response.json({
      txs: sorted.slice(from, from + 30).map(({ minute, type = "buy", wallet }) => ({
        actionId: `${wallet}-${minute}`, txHash: `tx-${wallet}-${minute}`, type, traderAddress: wallet, usdVolume: 200, amount: 5,
        timestamp: new Date(START + minute * 60_000).toISOString(), walletCategories: [category]
      })),
      ...(from + 30 < sorted.length ? { nextCursor: String(from + 30) } : {})
    })
  }) as unknown as typeof fetch
  return asked
}

const many = (count: number): ReadonlyArray<Row> => Array.from({ length: count }, (_, minute) => ({ minute, wallet: `w${minute}` }))
const noOwners: FindTraders = async () => []
const step = (mint: string, find = noOwners) => {
  jupiterPace.reset()
  return readEntrants(mint, find, new AbortController().signal)
}
const names = ({ entrants }: Awaited<ReturnType<typeof step>>) => entrants.map(({ trader }) => trader.address)

test("token kecil langsung lengkap, satu baris per wallet dengan total beli dan jualnya", async () => {
  const asked = serve(() => [{ minute: 1, wallet: "a" }, { minute: 2, wallet: "b" }, { minute: 3, wallet: "a", type: "sell" }, { minute: 4, wallet: "a" }])
  const history = await step("kecil")
  expect(history).toMatchObject({ gap: null, isLoading: false })
  expect(history.entrants).toMatchObject([
    { trader: { address: "a", kinds: ["kol"] }, firstAt: START + 60_000, isFirstKnown: true, boughtUsd: 400, soldUsd: 200 },
    { trader: { address: "b" }, boughtUsd: 200, soldUsd: 0 }
  ])
  expect(asked.every((url) => url.searchParams.get("minUsdVolume") === "100")).toBe(true)
})

test("token besar menampilkan pemain awal dan terbaru dulu, lalu tengahnya terisi sampai lengkap", async () => {
  serve(() => many(150))
  const first = await step("besar")
  expect(names(first)).toEqual([...Array.from({ length: 30 }, (_, i) => `w${i}`), ...Array.from({ length: 30 }, (_, i) => `w${120 + i}`)])
  expect(first).toMatchObject({ isLoading: true, gap: { from: START + 29 * 60_000, to: START + 120 * 60_000 } })
  expect(first.entrants.map(({ isFirstKnown }) => isFirstKnown)).toEqual([...Array(30).fill(true), ...Array(30).fill(false)])
  await step("besar")
  const last = await step("besar")
  expect(last).toMatchObject({ gap: null, isLoading: false })
  expect(last.entrants).toHaveLength(150)
  expect(last.entrants.every(({ isFirstKnown }) => isFirstKnown)).toBe(true)
}, 15_000)

test("yang terlalu ramai berhenti dibaca dan tetap ditandai belum lengkap", async () => {
  serve(() => many(900))
  let history = await step("ramai")
  for (let i = 0; i < 12 && history.isLoading; i += 1) history = await step("ramai")
  expect(history.isLoading).toBe(false)
  expect(history.gap).not.toBeNull()
  expect(history.entrants).toHaveLength(600)
}, 30_000)

test("trade baru setelah lama ditinggal tidak menyisakan celah", async () => {
  let count = 10
  const asked = serve(() => many(count))
  await step("ditinggal")
  const before = asked.length
  await step("ditinggal")
  expect(asked.length).toBe(before)
  count = 110
  Date.now = () => realNow() + 60_000
  expect(await step("ditinggal")).toMatchObject({ isLoading: true, gap: { from: START + 9 * 60_000, to: START + 80 * 60_000 } })
  let history = await step("ditinggal")
  for (let i = 0; i < 5 && history.isLoading; i += 1) history = await step("ditinggal")
  expect(history.gap).toBeNull()
  expect(history.entrants).toHaveLength(110)
}, 15_000)

test("wallet yang jualannya muncul duluan ditandai mungkin masuk lebih awal, dan perantara dibuang", async () => {
  serve(() => [{ minute: 1, wallet: "penjual", type: "sell" }, { minute: 2, wallet: "perantara" }])
  const find: FindTraders = async (_, signatures) =>
    signatures.map((signature) => ({ signature, buyer: signature.includes("perantara") ? "orang-lain" : null, seller: "penjual" }))
  await step("perantara", find)
  await Bun.sleep(20)
  const history = await step("perantara", find)
  expect(names(history)).toEqual(["penjual"])
  expect(history.entrants[0]?.isFirstKnown).toBe(false)
})

test("Jupiter yang gagal total dilaporkan gagal, bukan dianggap tidak ada yang masuk", async () => {
  globalThis.fetch = (async () => new Response("", { status: 500 })) as unknown as typeof fetch
  expect(step("gagal")).rejects.toThrow("Jupiter 500")
})

test("jawaban Jupiter yang lambat tidak menahan yang sudah datang, dan tidak diminta dua kali", async () => {
  const asked = serve(() => many(20))
  const fast = globalThis.fetch
  let release = () => {}
  const slow = new Promise<void>((resolve) => { release = resolve })
  globalThis.fetch = (async (input: string) => {
    if (new URL(input).searchParams.get("categories") === "whale") await slow
    return fast(input)
  }) as unknown as typeof fetch
  expect(await step("lambat")).toMatchObject({ isLoading: true, entrants: { length: 20 } })
  await step("lambat")
  release()
  expect(await step("lambat")).toMatchObject({ gap: null, isLoading: false })
  expect(asked.filter((url) => url.searchParams.get("categories") === "whale")).toHaveLength(2)
})

test("trade dari WebSocket langsung masuk tanpa bertanya lagi ke Jupiter, dan yang receh atau di luar golongan tidak", async () => {
  const asked = serve(() => [{ minute: 1, wallet: "lama" }])
  await step("langsung")
  const before = asked.length
  const live = (wallet: string, usdVolume: number, walletCategories: ReadonlyArray<string>) =>
    addLiveTrade("langsung", { actionId: `live-${wallet}`, type: "buy", traderAddress: wallet, txHash: `tx-${wallet}`, usdVolume, amount: 1, timestamp: new Date(START + 600_000).toISOString(), walletCategories })
  live("baru", 500, ["influencer"])
  live("lama", 300, [])
  live("receh", 20, ["influencer"])
  live("biasa", 900, [])
  const { entrants } = await step("langsung")
  expect(entrants.map(({ boughtUsd, trader }) => [trader.address, boughtUsd])).toEqual([["lama", 500], ["baru", 500]])
  expect(asked.length).toBe(before)
})

test("wallet catatan sendiri masuk meski Jupiter tidak menandainya KOL", async () => {
  const wallet = address("CNudZYFgpbT26fidsiNrWfHeGTBMMeVWqruZXsEkcUPc")
  setOwnLabels([{ address: wallet, name: "gake2", kind: "kol", twitter: null, avatar: null, emoji: "🎢", source: "own notes" }])
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input)
    if (!url.pathname.includes("/txs/")) {
      return Response.json({ identities: { [wallet]: { label: null, categoryId: null, usernames: { pump: { username: "upwardmanta0865" } }, tags: [] } } })
    }
    if (url.searchParams.get("categories") !== null) return Response.json({ txs: [] })
    return Response.json({
      txs: [{
        actionId: "gake2-1", txHash: "tx-gake2-1", type: "buy", traderAddress: wallet, usdVolume: 786, amount: 5,
        timestamp: new Date(START + 60_000).toISOString(), walletCategories: ["influencer"]
      }]
    })
  }) as unknown as typeof fetch
  const history = await step("catatan")
  expect(history.entrants).toMatchObject([{ trader: { address: wallet, name: "gake2", kinds: ["kol"], emoji: "🎢" }, boughtUsd: 786 }])
})
