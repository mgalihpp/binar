import { useSyncExternalStore } from "react"
import type { TradeAlert } from "../../domain/TradeAlert.ts"
import { type Words, words } from "../../domain/Words.ts"
import { say } from "../../report/language.ts"
import { tokenLinks } from "../../report/links.ts"
import { tradeAlertHtml } from "../../report/tradeAlertHtml.ts"
import { pathOf } from "./data.ts"
import { readSupply } from "./tokenSupply.ts"

export interface TelegramBot {
  readonly token: string
  readonly username: string
}

export interface TelegramChat {
  readonly id: number
  readonly name: string
}

interface Delivery {
  readonly at: number
  /** Null bila pesannya sampai. */
  readonly failure: Words | null
}

export interface TelegramLink {
  readonly bot: TelegramBot
  readonly chat: TelegramChat
  readonly isOn: boolean
  readonly last: Delivery | null
}

type Answer = { readonly isOk: true; readonly result: any } | { readonly isOk: false; readonly status: number; readonly failure: Words; readonly retrySeconds: number }

const LINK_KEY = "tideonix.telegram"
const SENT_KEY = "tideonix.telegramSent"
const MAX_SENT = 200
const TIMEOUT_MS = 15_000
const LONG_POLL_SECONDS = 20
const RETRY_MS = 3_000
const MAX_ATTEMPTS = 3
const MAX_RETRY_SECONDS = 60

const failureOf = (status: number, description: string): Words => {
  if (status === 401 || status === 404) return words("Token ditolak Telegram. Salin ulang dari @BotFather.", "Telegram rejected this token. Copy it again from @BotFather.")
  if (status === 403) return words("Bot tidak boleh mengirim ke chat ini. Buka bot-nya lalu tekan Start, atau buka blokirnya.", "The bot can't message this chat. Open the bot and press Start, or unblock it.")
  if (status === 409) return words("Bot ini sedang dipakai program lain, jadi chat-nya tidak bisa dicari otomatis. Isi ID chat di bawah, atau pakai bot baru.", "Another program is using this bot, so the chat can't be found automatically. Enter the chat ID below, or use a new bot.")
  if (status === 429) return words("Terlalu banyak pesan. Telegram meminta jeda sebentar.", "Too many messages. Telegram asked for a short pause.")
  if (/chat not found/i.test(description)) return words("Chat tidak ditemukan. Cek ID-nya, dan pastikan bot sudah di-Start atau dimasukkan ke grup itu.", "Chat not found. Check the ID, and make sure you've started the bot or added it to that group.")
  return words(`Telegram menolak permintaan ini (${status}).`, `Telegram rejected the request (${status}).`)
}

/** Dikirim sebagai form, bukan JSON: Telegram tidak menjawab preflight CORS yang dipicu oleh JSON. */
const call = async (token: string, method: string, params: Readonly<Record<string, string>>, signal?: AbortSignal, timeoutMs = TIMEOUT_MS): Promise<Answer> => {
  try {
    const timeout = AbortSignal.timeout(timeoutMs)
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      body: new URLSearchParams(params),
      signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout])
    })
    const body = await response.json()
    return body.ok === true
      ? { isOk: true, result: body.result }
      : { isOk: false, status: response.status, failure: failureOf(response.status, String(body.description)), retrySeconds: Number(body.parameters?.retry_after ?? 0) }
  } catch {
    return { isOk: false, status: 0, failure: words("Telegram tidak bisa dihubungi. Cek koneksi internetmu.", "Couldn't reach Telegram. Check your internet connection."), retrySeconds: 0 }
  }
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Pengguna sering menyalin seluruh pesan BotFather, jadi tokennya dicari di dalam teks. */
export const findToken = (text: string): string | null => /\d{6,}:[\w-]{30,}/.exec(text)?.[0] ?? null

export const checkBot = async (token: string): Promise<TelegramBot | Words> => {
  const answer = await call(token, "getMe", {})
  return answer.isOk ? { token, username: String(answer.result.username) } : answer.failure
}

const chatOf = (chat: any): TelegramChat => ({
  id: chat.id,
  name: chat.title ?? ([chat.first_name, chat.last_name].filter(Boolean).join(" ") || chat.username || String(chat.id))
})

export const checkChat = async (token: string, id: string): Promise<TelegramChat | Words> => {
  const answer = await call(token, "getChat", { chat_id: id })
  return answer.isOk ? chatOf(answer.result) : answer.failure
}

/**
 * Menunggu `/start <code>` dari tautan bot. Kode acaknya memastikan yang tersambung
 * adalah pengguna ini, bukan orang lain yang kebetulan mengirim pesan ke bot yang sama.
 */
export const waitForChat = async (token: string, code: string, signal: AbortSignal): Promise<TelegramChat | Words | null> => {
  let offset: number | null = null
  while (!signal.aborted) {
    const answer = await call(token, "getUpdates", { timeout: String(LONG_POLL_SECONDS), ...(offset === null ? {} : { offset: String(offset) }) }, signal, (LONG_POLL_SECONDS + 10) * 1000)
    if (signal.aborted) return null
    if (answer.isOk) {
      const updates: ReadonlyArray<any> = answer.result
      const started = updates.find(({ message }) => message?.text === `/start ${code}`)
      if (started !== undefined) return chatOf(started.message.chat)
      offset = updates.length === 0 ? offset : updates.at(-1).update_id + 1
    } else {
      if (answer.status >= 400 && answer.status < 500 && answer.status !== 429) return answer.failure
      await wait(Math.max(RETRY_MS, answer.retrySeconds * 1000))
    }
  }
  return null
}

const parseLink = (raw: string | null): TelegramLink | null => {
  try {
    const link = JSON.parse(raw ?? "null")
    return typeof link?.bot?.token === "string" && typeof link.bot.username === "string" && typeof link.chat?.id === "number" && typeof link.chat.name === "string"
      ? { bot: link.bot, chat: link.chat, isOn: link.isOn === true, last: link.last ?? null }
      : null
  } catch {
    return null
  }
}

let cached: { readonly raw: string | null; readonly link: TelegramLink | null } = { raw: null, link: null }
/** Selalu mengikuti localStorage, supaya bot yang diputus di satu tab berhenti juga di tab lain. */
export const telegramLink = (): TelegramLink | null => {
  const raw = localStorage.getItem(LINK_KEY)
  if (raw !== cached.raw) cached = { raw, link: parseLink(raw) }
  return cached.link
}

const listeners = new Set<() => void>()
const store = (link: TelegramLink | null): void => {
  if (link === null) localStorage.removeItem(LINK_KEY)
  else localStorage.setItem(LINK_KEY, JSON.stringify(link))
  for (const listener of listeners) listener()
}

export const useTelegram = (): TelegramLink | null =>
  useSyncExternalStore((listener) => {
    listeners.add(listener)
    addEventListener("storage", listener)
    return () => {
      listeners.delete(listener)
      removeEventListener("storage", listener)
    }
  }, telegramLink)

export const disconnectTelegram = (): void => store(null)
export const setTelegramOn = (isOn: boolean): void => {
  const link = telegramLink()
  if (link !== null) store({ ...link, isOn })
}

const record = (target: TelegramLink, failure: Words | null): void => {
  const link = telegramLink()
  // Selama pesan dikirim, pengguna bisa memutus bot atau menggantinya.
  if (link?.bot.token === target.bot.token && link.chat.id === target.chat.id) store({ ...link, last: { at: Date.now(), failure } })
}

const send = async (link: TelegramLink, html: string, buttons: ReadonlyArray<{ readonly text: string; readonly url: string }>): Promise<void> => {
  const params = {
    chat_id: String(link.chat.id),
    rich_message: JSON.stringify({ html, skip_entity_detection: true }),
    reply_markup: JSON.stringify({ inline_keyboard: buttons.length === 0 ? [] : [buttons] })
  }
  for (let attempt = 1; ; attempt++) {
    const answer = await call(link.bot.token, "sendRichMessage", params)
    if (answer.isOk) return record(link, null)
    // Hanya 429 yang pasti belum terkirim. Mengulang kegagalan lain bisa membuat pesan ganda.
    if (answer.status !== 429 || attempt === MAX_ATTEMPTS || answer.retrySeconds > MAX_RETRY_SECONDS) return record(link, answer.failure)
    await wait(Math.max(1, answer.retrySeconds) * 1000)
  }
}

export const sendTest = async (): Promise<void> => {
  const link = telegramLink()
  if (link === null) return
  await send(link, say(
    "<p>🔔 <b>Tideonix tersambung.</b></p><p>Alert beli dan jual akan dikirim ke chat ini selama Tideonix terbuka di browser.</p>",
    "<p>🔔 <b>Tideonix is connected.</b></p><p>Buy and sell alerts will be sent to this chat while Tideonix is open in your browser.</p>"
  ), [])
}

export const connectTelegram = (bot: TelegramBot, chat: TelegramChat): Promise<void> => {
  store({ bot, chat, isOn: true, last: null })
  return sendTest()
}

/** Setiap tab memantau sendiri, jadi trade yang sudah diambil tab lain dilewati. */
const claim = async (alerts: ReadonlyArray<TradeAlert>): Promise<ReadonlyArray<TradeAlert>> => {
  const take = () => {
    const saved: unknown = JSON.parse(localStorage.getItem(SENT_KEY) ?? "[]")
    const sent: ReadonlyArray<unknown> = Array.isArray(saved) ? saved : []
    const fresh = alerts.filter(({ trade }) => !sent.includes(trade.id))
    localStorage.setItem(SENT_KEY, JSON.stringify([...fresh.map(({ trade }) => trade.id), ...sent].slice(0, MAX_SENT)))
    return fresh
  }
  // Web Locks hanya ada di HTTPS dan localhost.
  return "locks" in navigator ? navigator.locks.request(SENT_KEY, take) : take()
}

export const pushAlerts = async (alerts: ReadonlyArray<TradeAlert>): Promise<void> => {
  const link = telegramLink()
  if (link === null || !link.isOn) return
  for (const [mint, trades] of Map.groupBy(await claim(alerts), (alert) => alert.mint)) {
    const symbol = trades[0]?.symbol ?? ""
    await send(link, tradeAlertHtml(symbol, trades, await readSupply(mint)), [
      // Telegram menolak tombol yang mengarah ke localhost.
      ...(location.protocol === "https:" ? [{ text: say("Buka di Tideonix", "Open in Tideonix"), url: `${location.origin}${pathOf({ page: "token", address: mint, tab: "trades" })}` }] : []),
      ...tokenLinks(mint).filter(({ label }) => label === "DexScreener").map(({ href, label }) => ({ text: label, url: href }))
    ])
  }
}
