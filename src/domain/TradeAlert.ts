import { type Trade, WATCHED_GROUPS, WATCHED_KINDS, type WatchedGroup } from "./Trade.ts"

export const SIDES = ["buy", "sell"] as const satisfies ReadonlyArray<Trade["side"]>

/** Satu aturan per token. */
export interface AlertRule {
  readonly mint: string
  readonly symbol: string
  readonly icon: string
  readonly sides: ReadonlyArray<Trade["side"]>
  readonly kinds: ReadonlyArray<WatchedGroup>
  readonly minUsd: number
  readonly isOn: boolean
}

export interface TradeAlert {
  readonly mint: string
  readonly symbol: string
  readonly icon: string
  readonly trade: Trade
}

/** Setiap aturan dibaca tersendiri tiap beberapa detik, jadi jumlahnya dibatasi. */
export const MAX_RULES = 20
const MAX_MIN_USD = 1e9
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

export const defaultRule = (token: Pick<AlertRule, "mint" | "symbol" | "icon">): AlertRule =>
  ({ ...token, sides: SIDES, kinds: WATCHED_KINDS, minUsd: 500, isOn: true })

/** Aturan datang dari penyimpanan browser, file, dan permintaan HTTP. Null bila isinya tidak sah. */
export const parseRule = (value: unknown): AlertRule | null => {
  if (typeof value !== "object" || value === null) return null
  const { icon, isOn, kinds, mint, minUsd, sides, symbol } = value as Record<string, unknown>
  if (typeof mint !== "string" || !ADDRESS.test(mint)) return null
  if (typeof symbol !== "string" || typeof icon !== "string" || typeof isOn !== "boolean") return null
  if (typeof minUsd !== "number" || !(minUsd >= 1 && minUsd <= MAX_MIN_USD)) return null
  if (!Array.isArray(sides) || !Array.isArray(kinds)) return null
  const rule = {
    mint,
    symbol: symbol.slice(0, 40),
    icon: icon.slice(0, 500),
    sides: SIDES.filter((side) => sides.includes(side)),
    kinds: WATCHED_GROUPS.filter((kind) => kinds.includes(kind)),
    minUsd,
    isOn
  }
  return rule.sides.length === 0 || rule.kinds.length === 0 ? null : rule
}

export const parseRules = (value: unknown): ReadonlyArray<AlertRule> =>
  Array.isArray(value) ? value.flatMap((item) => parseRule(item) ?? []).slice(0, MAX_RULES) : []

/** Aturan lama tetap di tempatnya, yang baru masuk di depan. */
export const withRule = (rules: ReadonlyArray<AlertRule>, rule: AlertRule): ReadonlyArray<AlertRule> =>
  rules.some(({ mint }) => mint === rule.mint) ? rules.map((old) => (old.mint === rule.mint ? rule : old)) : [rule, ...rules]

export const withoutRule = (rules: ReadonlyArray<AlertRule>, mint: string): ReadonlyArray<AlertRule> =>
  rules.filter((rule) => rule.mint !== mint)
