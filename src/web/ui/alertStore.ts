import { useSyncExternalStore } from "react"
import { type AlertRule, parseRules, type TradeAlert, withoutRule, withRule } from "../../domain/TradeAlert.ts"
import { type Words, words } from "../../domain/Words.ts"
import { SOUND_KEYS, type SoundKey } from "./alertSound.ts"

export const POSITIONS = ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"] as const
export type Position = typeof POSITIONS[number]
/** Dalam detik. Nol berarti tetap tampil sampai ditutup. */
export const DURATIONS = [5, 10, 20, 60, 0] as const

/** Selera tiap perangkat, jadi hanya disimpan di browser. */
export interface AlertLook {
  readonly position: Position
  readonly seconds: number
  readonly buySound: SoundKey
  readonly sellSound: SoundKey
  readonly volume: number
  /** Notifikasi sistem saat tab lain sedang dibuka. */
  readonly isNotifying: boolean
}

interface AlertState {
  readonly rules: ReadonlyArray<AlertRule>
  readonly history: ReadonlyArray<TradeAlert>
  readonly look: AlertLook
  /** Aturannya tersimpan di server sendiri, tempat bot Telegram ikut membacanya. */
  readonly isShared: boolean
}

const RULES_KEY = "tideonix.alertRules"
const HISTORY_KEY = "tideonix.alertHistory"
const LOOK_KEY = "tideonix.alertLook"
const MAX_HISTORY = 50
const DEFAULT_LOOK: AlertLook = { position: "bottom-right", seconds: 10, buySound: "up", sellSound: "down", volume: .7, isNotifying: false }

const readJson = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null")
  } catch {
    return null
  }
}

export const parseLook = (value: unknown): AlertLook => {
  const saved = (typeof value === "object" && value !== null ? value : {}) as Partial<Record<keyof AlertLook, unknown>>
  const oneOf = <A>(options: ReadonlyArray<A>, chosen: unknown, fallback: A): A => options.find((option) => option === chosen) ?? fallback
  return {
    position: oneOf(POSITIONS, saved.position, DEFAULT_LOOK.position),
    seconds: oneOf<number>(DURATIONS, saved.seconds, DEFAULT_LOOK.seconds),
    buySound: oneOf(SOUND_KEYS, saved.buySound, DEFAULT_LOOK.buySound),
    sellSound: oneOf(SOUND_KEYS, saved.sellSound, DEFAULT_LOOK.sellSound),
    volume: typeof saved.volume === "number" && saved.volume >= 0 && saved.volume <= 1 ? saved.volume : DEFAULT_LOOK.volume,
    isNotifying: saved.isNotifying === true
  }
}

const isAlert = (value: unknown): value is TradeAlert => {
  const { icon, mint, trade } = (value ?? {}) as Partial<TradeAlert>
  return typeof mint === "string" && typeof icon === "string" && typeof trade?.id === "string" && Array.isArray(trade.trader?.kinds)
}
const parseHistory = (value: unknown): ReadonlyArray<TradeAlert> => (Array.isArray(value) ? value.filter(isAlert).slice(0, MAX_HISTORY) : [])

let state: AlertState = {
  rules: parseRules(readJson(RULES_KEY)),
  history: parseHistory(readJson(HISTORY_KEY)),
  look: parseLook(readJson(LOOK_KEY)),
  isShared: false
}
const listeners = new Set<() => void>()

const update = (change: Partial<AlertState>): void => {
  state = { ...state, ...change }
  if (change.rules !== undefined) localStorage.setItem(RULES_KEY, JSON.stringify(state.rules))
  if (change.history !== undefined) localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history))
  if (change.look !== undefined) localStorage.setItem(LOOK_KEY, JSON.stringify(state.look))
  for (const listener of listeners) listener()
}

export const alertState = (): AlertState => state
const subscribeAlerts = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export const useAlerts = (): AlertState => useSyncExternalStore(subscribeAlerts, alertState)

/** Hanya untuk lencana jumlahnya: snapshot angka, jadi riwayat baru tidak me-render ulang tombol header. */
export const useActiveAlertCount = (): number =>
  useSyncExternalStore(subscribeAlerts, () => state.rules.filter(({ isOn }) => isOn).length)

/** Aturan satu token, atau undefined. Referensinya stabil selama aturannya tidak diganti. */
export const useAlertRule = (mint: string): AlertRule | undefined =>
  useSyncExternalStore(subscribeAlerts, () => state.rules.find((rule) => rule.mint === mint))

/** Server sendiri menjadi acuan. Vercel menjawab 204 karena tidak menyimpan aturan, jadi aturan di browser yang dipakai. */
export const syncRules = async (): Promise<void> => {
  try {
    const response = await fetch("/api/alerts")
    if (response.status === 204) update({ isShared: false })
    else if (response.ok) update({ rules: parseRules(await response.json()), isShared: true })
  } catch {
    // Server sedang tidak terjangkau: aturan terakhir di browser tetap dipakai.
  }
}

/** Mengembalikan pesan kesalahan, atau null bila tersimpan. */
const change = async (rules: ReadonlyArray<AlertRule>, path: string, init: RequestInit): Promise<Words | null> => {
  if (!state.isShared) {
    update({ rules })
    return null
  }
  try {
    const response = await fetch(path, init)
    const body = await response.json()
    if (!response.ok) return body.words
    update({ rules: parseRules(body) })
    return null
  } catch {
    return words("Belum tersimpan. Server Tideonix tidak bisa dihubungi.", "Not saved. Couldn't reach the Tideonix server.")
  }
}

export const saveRule = (rule: AlertRule): Promise<Words | null> =>
  change(withRule(state.rules, rule), "/api/alerts", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(rule) })
export const deleteRule = (mint: string): Promise<Words | null> =>
  change(withoutRule(state.rules, mint), `/api/alerts/${encodeURIComponent(mint)}`, { method: "DELETE" })

export const setLook = (look: Partial<AlertLook>): void => update({ look: { ...state.look, ...look } })
export const addHistory = (alerts: ReadonlyArray<TradeAlert>): void => update({ history: [...alerts, ...state.history].slice(0, MAX_HISTORY) })
export const clearHistory = (): void => update({ history: [] })
