import { afterAll, beforeEach, expect, test } from "bun:test"
import type { TradeAlert } from "../../src/domain/TradeAlert.ts"

const saved = new Map<string, string>()
const realFetch = globalThis.fetch
const realGlobals = { localStorage: globalThis.localStorage, location: globalThis.location }
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key)
  },
  location: { protocol: "https:", origin: "https://tideonix.example", pathname: "/", hash: "" }
})
const { connectTelegram, disconnectTelegram, findToken, pushAlerts, setTelegramOn, telegramLink, waitForChat } = await import("../../src/web/ui/telegramPush.ts")

const TOKEN = `123456789:${"A".repeat(35)}`
const bot = { token: TOKEN, username: "tes_bot" }
const chat = { id: 7, name: "Tes" }
const alert = (id: string, mint = "MintA"): TradeAlert => ({
  mint, symbol: "<b>TOK", icon: "",
  trade: { id, side: "buy", trader: { address: "abc", name: null, twitter: null, kinds: [] }, valueUsd: 900, amount: 1, tradedAt: 1_766_800_000_500, signature: `tx-${id}`, ownership: "confirmed" }
})

let calls: Array<{ url: string; params: URLSearchParams }> = []
let answers: Array<Response> = []
beforeEach(() => {
  saved.clear()
  calls = []
  answers = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (String(url).includes("/api/token/")) return Response.json({ token: { priceUsd: 2, marketCap: 2_000 } })
    calls.push({ url, params: init.body as URLSearchParams })
    return answers.shift() ?? Response.json({ ok: true, result: {} })
  }) as unknown as typeof fetch
})
afterAll(() => {
  globalThis.fetch = realFetch
  Object.assign(globalThis, realGlobals)
})

const refuse = (status: number, parameters = {}) => Response.json({ ok: false, error_code: status, description: "ditolak", parameters }, { status })

test("token ditemukan di dalam pesan BotFather", () => {
  expect(findToken(`Use this token to access the HTTP API:\n${TOKEN}\nKeep it secure`)).toBe(TOKEN)
  expect(findToken("123:pendek")).toBeNull()
})

test("hanya chat dengan kode yang cocok yang tersambung", async () => {
  const update = (update_id: number, text: string, id: number) => ({ update_id, message: { text, chat: { id, first_name: "Orang", last_name: String(id) } } })
  answers = [
    Response.json({ ok: true, result: [update(10, "/start", 1), update(11, "/start salah", 2)] }),
    Response.json({ ok: true, result: [update(12, "/start kode", 3)] })
  ]
  expect(await waitForChat(TOKEN, "kode", new AbortController().signal)).toEqual({ id: 3, name: "Orang 3" })
  expect(calls[1]?.params.get("offset")).toBe("12")
})

test("bot yang dipakai program lain dilaporkan, bukan ditunggu terus", async () => {
  answers = [refuse(409)]
  expect(await waitForChat(TOKEN, "kode", new AbortController().signal)).toHaveProperty("id", expect.stringContaining("program lain"))
})

test("satu pesan per token, tanpa mengulang trade yang sudah dikirim", async () => {
  await connectTelegram(bot, chat)
  calls = []
  await pushAlerts([alert("1"), alert("2"), alert("3", "MintB")])
  await pushAlerts([alert("2"), alert("3", "MintB")])
  expect(calls).toHaveLength(2)
  expect(calls[0]?.url).toBe(`https://api.telegram.org/bot${TOKEN}/sendRichMessage`)
  expect(calls[0]?.params.get("chat_id")).toBe("7")
  const { html } = JSON.parse(calls[0]?.params.get("rich_message") ?? "")
  expect(html).toContain("tx-1")
  expect(html).toContain("tx-2")
  expect(html).toContain("MC $900K · $900")
  expect(html).toContain('<tg-time unix="1766800000" format="T">')
  expect(html).toContain("&lt;b&gt;TOK")
  expect(calls[0]?.params.get("reply_markup")).toContain("https://tideonix.example/token/MintA#trades")
  expect(telegramLink()?.last?.failure).toBeNull()
})

test("diam selama dijeda dan setelah diputus", async () => {
  await connectTelegram(bot, chat)
  calls = []
  setTelegramOn(false)
  await pushAlerts([alert("1")])
  disconnectTelegram()
  await pushAlerts([alert("2")])
  expect(calls).toEqual([])
  expect([...saved.values()].join()).not.toContain(TOKEN)
})

test("429 diulang, penolakan lain dicatat sekali", async () => {
  await connectTelegram(bot, chat)
  calls = []
  answers = [refuse(429, { retry_after: 1 })]
  await pushAlerts([alert("1")])
  expect(calls).toHaveLength(2)
  expect(telegramLink()?.last?.failure).toBeNull()
  answers = [refuse(403)]
  await pushAlerts([alert("2")])
  expect(calls).toHaveLength(3)
  expect(telegramLink()?.last?.failure?.id).toContain("Start")
})
