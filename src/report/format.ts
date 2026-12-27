import type { Unit } from "../domain/Criteria.ts"
import type { Timeframe } from "../domain/Pool.ts"
import { say } from "./language.ts"

const SCALES = [[1e9, "B"], [1e6, "M"], [1e3, "K"]] as const

/** 1234567 menjadi "1.23M". */
export const compact = (value: number): string => {
  const size = Math.abs(value)
  // Dibandingkan setelah pembulatan, supaya 999.999 menjadi "1M" dan bukan "1000K".
  const scale = SCALES.find(([limit]) => size >= limit * 0.9995)
  if (scale === undefined) return trim(value, size >= 100 || Number.isInteger(value) ? 0 : 2)
  const scaled = value / scale[0]
  return `${trim(scaled, Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2)}${scale[1]}`
}

const trim = (value: number, digits: number): string => {
  const text = value.toFixed(digits)
  return digits === 0 ? text : text.replace(/\.?0+$/, "")
}

export const usd = (value: number): string => (value < 0 ? `-$${compact(-value)}` : `$${compact(value)}`)

export const percent = (value: number): string => {
  const size = Math.abs(value)
  const digits = size >= 100 ? 0 : size >= 10 ? 1 : size >= 0.01 || size === 0 ? 2 : 4
  return `${value.toFixed(digits)}%`
}

export const signed = (text: string, value: number): string => (value > 0 ? `+${text}` : text)
export const signedPercent = (value: number): string => signed(percent(value), value)

const SUBSCRIPTS = "₀₁₂₃₄₅₆₇₈₉"

/** Harga sangat kecil memakai notasi 0.0₅834 seperti di DexScreener: lima nol setelah koma. */
export const price = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return say("tidak tersedia", "unavailable")
  if (value >= 1000) return value.toLocaleString("en-US", { maximumFractionDigits: 2 })
  if (value >= 1) return trim(value, 4)
  const zeros = Math.floor(-Math.log10(value) + 1e-9)
  if (zeros < 4) return trim(value, zeros + 4)
  const digits = trim(value * 10 ** zeros, 4).replace("0.", "")
  return `0.0${[...String(zeros)].map((digit) => SUBSCRIPTS[Number(digit)]).join("")}${digits}`
}

const units = (count: number, id: string, en: string): string => `${count} ${say(id, count === 1 ? en : `${en}s`)}`

export const hours = (value: number): string => {
  if (value < 1) return units(Math.max(1, Math.round(value * 60)), "menit", "minute")
  if (value < 48) return units(Math.floor(value), "jam", "hour")
  const days = Math.floor(value / 24)
  return days < 60 ? units(days, "hari", "day") : days < 730 ? units(Math.floor(days / 30), "bulan", "month") : units(Math.floor(days / 365), "tahun", "year")
}

export const age = (timestamp: number, now: number): string =>
  timestamp > 0 ? hours((now - timestamp) / 3_600_000) : say("tidak tersedia", "unavailable")

const CLOCK = [[86_400, "hari", "d"], [3_600, "jam", "h"], [60, "mnt", "m"], [1, "dtk", "s"]] as const

/** Waktu berlalu yang ringkas untuk kolom tabel: "43 dtk" atau "43s". */
export const elapsed = (timestamp: number, now: number): string => {
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000))
  const [size, id, en] = CLOCK.find(([size]) => seconds >= size) ?? CLOCK[3]
  const count = Math.floor(seconds / size)
  return say(`${count} ${id}`, `${count}${en}`)
}

/** "26 Jun 2024", untuk waktu yang terlalu lama bila dihitung dalam hari. */
export const day = (timestamp: number): string =>
  new Date(timestamp).toLocaleDateString(say("id-ID", "en-GB"), { day: "numeric", month: "short", year: "numeric" })

export const shortAddress = (address: string): string => `${address.slice(0, 4)}…${address.slice(-4)}`

const UNIT_FORMAT: Record<Unit, (value: number) => string> = {
  percent,
  usd,
  count: compact,
  ratio: (value) => `${value.toFixed(2)}x`,
  score: (value) => trim(value, 2),
  hours
}
export const withUnit = (value: number, unit: Unit): string => UNIT_FORMAT[unit](value)

/** Bentuk jendela waktu dari Meteora selalu angka diikuti m atau h. */
export const timeframeLabel = (timeframe: Timeframe): string =>
  timeframe.endsWith("m") ? units(parseInt(timeframe), "menit", "minute") : units(parseInt(timeframe), "jam", "hour")
