import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test"
import { Effect } from "effect"
import { makeTradeStream, tradeStream } from "../../src/wallets/jupiterStream.ts"
import { jupiterPace } from "../../src/wallets/jupiterPace.ts"
import { readTrades } from "../../src/wallets/jupiterTrades.ts"
import { toResponse } from "../../src/web/api.ts"

const START = Date.parse("2026-12-26T07:00:00Z")
const at = (second: number) => setSystemTime(START + second * 1000)
const wire = (id: string, second: number, asset = "mint", isValidPosition = true) => ({
  asset, isValidPosition, actionId: id, type: "buy", traderAddress: "wallet", txHash: `tx-${id}`, usdVolume: 10, amount: 5,
  timestamp: new Date(START + second * 1000).toISOString()
})

class FakeSocket {
  static opened: Array<FakeSocket> = []
  readonly sent: Array<{ readonly type: string; readonly assets: ReadonlyArray<string> }> = []
  isClosed = false
  onopen: (() => void) | null = null
  onmessage: ((event: { readonly data: string }) => void) | null = null
  onclose: (() => void) | null = null
  constructor() { FakeSocket.opened.push(this) }
  send(text: string) { this.sent.push(JSON.parse(text)) }
  close() { this.isClosed = true }
  push(...data: ReadonlyArray<object>) { this.onmessage?.({ data: JSON.stringify({ type: "actions", data }) }) }
}
const latest = (): FakeSocket => {
  const socket = FakeSocket.opened.at(-1)
  if (socket === undefined) throw new Error("belum tersambung")
  return socket
}

const realFetch = globalThis.fetch
const realSocket = globalThis.WebSocket
let stops: Array<() => void> = []
beforeEach(() => {
  FakeSocket.opened = []
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket
  jupiterPace.reset()
  at(0)
})
afterEach(() => {
  for (const stop of stops) stop()
  stops = []
  globalThis.fetch = realFetch
  globalThis.WebSocket = realSocket
  setSystemTime()
})

/** REST palsu yang isinya bisa diubah selama tes. */
const serve = () => {
  const rest = { txs: [] as ReadonlyArray<object>, asked: 0 }
  globalThis.fetch = (async (input: string) => {
    if (!String(input).includes("/txs/")) return Response.json({ identities: {} })
    rest.asked += 1
    return Response.json({ txs: rest.txs })
  }) as unknown as typeof fetch
  return rest
}
const reader = (mint: string) => async () => (await readTrades(mint, async () => [], new AbortController().signal)).map(({ id }) => id)

test("trade dari WebSocket tampil tanpa bertanya ke REST, dan REST mengisi celah setelah koneksi putus", async () => {
  const rest = serve()
  const read = reader("mint-utuh")
  let woken = 0
  stops.push(tradeStream.watch("mint-utuh", () => { woken += 1 }))
  const socket = latest()
  socket.onopen?.()
  expect(socket.sent).toEqual([{ type: "subscribe:txns", assets: ["mint-utuh"] }])

  const [a, b, c, d] = [wire("a", 1, "mint-utuh"), wire("b", 7, "mint-utuh"), wire("c", 13, "mint-utuh"), wire("d", 50, "mint-utuh")]
  at(5)
  rest.txs = [a]
  expect(await read()).toEqual(["a"])
  at(8)
  socket.push(b, wire("arbitrase", 7, "mint-utuh", false))
  expect(woken).toBe(1)
  expect(await read()).toEqual(["b", "a"])
  expect(rest.asked).toBe(1)

  at(11)
  rest.txs = [b, a]
  await read()
  expect(rest.asked).toBe(2)
  at(38)
  socket.push(c)
  expect(await read()).toEqual(["c", "b", "a"])
  expect(rest.asked).toBe(2)

  socket.onclose?.()
  at(51)
  rest.txs = [d, c, b, a]
  expect(await read()).toEqual(["d", "c", "b", "a"])
  expect(rest.asked).toBe(3)
})

test("token yang trade-nya hanya dikirim sebagian kembali memakai REST", async () => {
  const rest = serve()
  const read = reader("mint-bolong")
  let woken = 0
  stops.push(tradeStream.watch("mint-bolong", () => { woken += 1 }))
  latest().onopen?.()
  const first = wire("a", 1, "mint-bolong")
  at(5)
  rest.txs = [first]
  await read()
  at(8)
  latest().push(wire("c", 8, "mint-bolong"))
  at(11)
  rest.txs = [wire("c", 8, "mint-bolong"), wire("b", 7, "mint-bolong"), first]
  expect(await read()).toEqual(["c", "b", "a"])
  latest().push(wire("d", 12, "mint-bolong"))
  expect(woken).toBe(1)
  at(12)
  await read()
  expect(rest.asked).toBe(3)
  expect(latest().isClosed).toBe(false)
})

test("koneksi yang berhenti mengirim diganti, dan satu koneksi dipakai bersama", async () => {
  let now = 0
  const stream = makeTradeStream(() => new FakeSocket() as unknown as WebSocket, () => now)
  const stopA = stream.watch("a", () => {})
  const stopTab = stream.watch("b", () => {})
  const stopAlert = stream.watch("b", () => {})
  const first = latest()
  first.onopen?.()
  expect(first.sent).toEqual([{ type: "subscribe:txns", assets: ["a", "b"] }])
  stopTab()
  expect(first.sent).toHaveLength(1)
  stopAlert()
  expect(first.sent.at(-1)).toEqual({ type: "unsubscribe:txns", assets: ["b"] })

  first.push(wire("1", 1, "a"))
  expect(stream.since("a", 3_999)).toBeNull()
  expect(stream.since("a", 4_000)).toMatchObject({ isVerified: false })
  expect(stream.verify("a", [wire("1", 1, "a")])).toBe(true)
  expect(stream.since("a", 4_000)).toMatchObject({ isVerified: true })
  now = 40_000
  expect(stream.verify("a", [wire("2", 39, "a")])).toBe(false)
  expect([first.isClosed, stream.since("a", now)]).toEqual([true, null])
  await Bun.sleep(1_100)
  expect(FakeSocket.opened).toHaveLength(2)
  latest().onopen?.()
  expect(latest().sent).toEqual([{ type: "subscribe:txns", assets: ["a"] }])
  stopA()
})

test("jawaban yang belum lengkap tidak disimpan CDN", async () => {
  const cacheOf = async (owners: ReadonlyArray<string>) =>
    (await Effect.runPromise(toResponse(Effect.succeed(owners), ({ length }) => length === 2))).headers.get("vercel-cdn-cache-control")
  expect([await cacheOf(["a"]), await cacheOf(["a", "b"])]).toEqual(["no-store", null])
})
