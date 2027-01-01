import type { Timeframe } from "./Pool.ts"

/** Lama satu candle. */
export const CANDLE_MS: Record<Timeframe, number> = {
  "1m": 60_000,
  "5m": 5 * 60_000,
  "30m": 30 * 60_000,
  "1h": 3_600_000,
  "2h": 2 * 3_600_000,
  "4h": 4 * 3_600_000,
  "12h": 12 * 3_600_000,
  "24h": 24 * 3_600_000
}

export interface Candle {
  readonly openedAt: number
  readonly open: number
  readonly high: number
  readonly low: number
  readonly close: number
  readonly volumeUsd: number
}

export interface PoolCandles {
  /** Dari yang terlama ke yang terbaru, tanpa waktu kembar. Harganya token Y per token X, seperti di Meteora. */
  readonly candles: ReadonlyArray<Candle>
  /** Harga SOL dalam USD pada tiap candle di atas. Null bila tidak bisa dibaca. */
  readonly solUsd: ReadonlyArray<number> | null
}

/** Menyatukan potongan riwayat. Bila waktunya sama, potongan yang belakangan yang dipakai. */
export const joinCandles = (pages: ReadonlyArray<ReadonlyArray<Candle>>): ReadonlyArray<Candle> =>
  [...new Map(pages.flat().map((candle) => [candle.openedAt, candle])).values()].toSorted((a, b) => a.openedAt - b.openedAt)

/**
 * Lonjakan di atas ini dalam satu candle hampir selalu data rusak.
 * Jupiter kadang menulis close puluhan ribu kali terlalu tinggi, lalu candle berikutnya mewarisi open dan high itu.
 */
export const MAX_CANDLE_JUMP = 25

const withinJump = (value: number, ref: number): boolean =>
  value > 0 && ref > 0 && value / ref <= MAX_CANDLE_JUMP && ref / value <= MAX_CANDLE_JUMP

/** Harga live yang melonjak jauh dari candle terakhir dibuang, supaya satu trade rusak tidak meregangkan sumbu. */
export const isPlausiblePrice = (price: number, ref: number): boolean => withinJump(price, ref)

const median = (values: ReadonlyArray<number>): number => {
  const sorted = values.toSorted((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

/**
 * Gerak live yang masih masuk akal dibanding rentang candle belakangan.
 * Trade yang ditandai harga tidak sah bisa meleset beberapa puluh persen, jauh di bawah batas 25 kali.
 */
export const liveMoveLimit = (candles: ReadonlyArray<Candle>): number => {
  const ranges = candles.slice(-30).flatMap((candle) => candle.close > 0 ? [(candle.high - candle.low) / candle.close] : [])
  return Math.min(MAX_CANDLE_JUMP - 1, Math.max(median(ranges) * 10, 0.02))
}

/** Harga live harus dekat dengan candle terakhir, bukan hanya di bawah lonjakan 25 kali. */
export const acceptsLivePrice = (candles: ReadonlyArray<Candle>, price: number): boolean => {
  const ref = candles.at(-1)?.close
  if (ref === undefined) return price > 0
  if (!isPlausiblePrice(price, ref)) return false
  return Math.abs(price / ref - 1) <= liveMoveLimit(candles)
}

/** Tick live yang wick-nya sudah tidak masuk akal dibuang, supaya poll mengembalikan candle yang benar. */
export const keepsLiveTick = (tick: Candle, polled: Candle, recent: ReadonlyArray<Candle>): boolean => {
  if (tick.openedAt > polled.openedAt) return acceptsLivePrice(recent, tick.close)
  if (tick.openedAt < polled.openedAt) return false
  if (!acceptsLivePrice(recent, tick.high) || !acceptsLivePrice(recent, tick.low) || !acceptsLivePrice(recent, tick.close)) return false
  return tick.high > polled.high || tick.low < polled.low || tick.close !== polled.close
}

/**
 * Mengembalikan open, close, high, dan low yang melonjak jauh dari harga sekitarnya.
 * Gerak besar yang bertahan di candle berikutnya tetap dipakai.
 */
export const repairCandles = (candles: ReadonlyArray<Candle>): ReadonlyArray<Candle> => {
  const repaired: Array<Candle> = []
  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i]!
    const prev = repaired.at(-1)?.close
    const next = candles[i + 1]?.close
    // Candle pertama belum punya harga sebelumnya. Pakai badannya sendiri, jangan close tetangga yang bisa sedang rusak.
    const own = withinJump(candle.close, candle.open) ? candle.close : candle.open
    const ref = prev ?? own
    if (!(ref > 0) || !(candle.open > 0) || !(candle.close > 0) || !(candle.high > 0) || !(candle.low > 0)) {
      repaired.push(candle)
      continue
    }
    const open = withinJump(candle.open, ref) ? candle.open : ref
    const closeHeld = next !== undefined && withinJump(candle.close, next) && withinJump(next, ref) === false
    const close = withinJump(candle.close, ref) || closeHeld ? candle.close : ref
    const top = Math.max(open, close)
    const bottom = Math.min(open, close)
    // Wick palsu menarik sumbu harga, jadi high yang jauh di atas badan candle dibuang.
    const high = candle.high > top * MAX_CANDLE_JUMP ? top : Math.max(candle.high, top)
    const low = candle.low < bottom / MAX_CANDLE_JUMP ? bottom : Math.min(candle.low, bottom)
    repaired.push({ ...candle, open, high, low, close })
  }
  return repaired
}

/** Harga tutup `reference` pada waktu tiap candle. Waktu yang bolong memakai harga terakhir sebelumnya. */
export const closesAt = (candles: ReadonlyArray<Candle>, reference: ReadonlyArray<Candle>): ReadonlyArray<number> | null => {
  let next = 0
  let close = reference[0]?.close
  if (close === undefined) return null
  const closes: Array<number> = []
  for (const { openedAt } of candles) {
    for (let entry = reference[next]; entry !== undefined && entry.openedAt <= openedAt; entry = reference[++next]) close = entry.close
    closes.push(close)
  }
  return closes
}

/** Mengalikan harga, misalnya menjadi market cap: harga quote dalam USD kali suplai. */
export const scaleCandle = (candle: Candle, factor: number): Candle => ({
  ...candle,
  open: candle.open * factor,
  high: candle.high * factor,
  low: candle.low * factor,
  close: candle.close * factor
})

/** Mengubah harga menjadi `quote` per `base`. Saat harga dibalik, yang tertinggi menjadi yang terendah. */
export const orientCandle = (candle: Candle, baseIsX: boolean): Candle =>
  baseIsX ? candle : { ...candle, open: 1 / candle.open, high: 1 / candle.low, low: 1 / candle.high, close: 1 / candle.close }

/** Harga pool disimpan sebagai token Y per token X. */
export const yPerXFromUsd = (baseUsd: number, quoteUsd: number, baseIsX: boolean): number | null => {
  if (!(baseUsd > 0) || !(quoteUsd > 0)) return null
  return baseIsX ? baseUsd / quoteUsd : quoteUsd / baseUsd
}

/** Memperbarui candle yang sedang berjalan, atau membuka candle baru, sambil menambah volume trade live. */
export const applyLivePrice = (candles: ReadonlyArray<Candle>, timeframe: Timeframe, at: number, price: number, tradedUsd = 0): ReadonlyArray<Candle> => {
  if (!(price > 0) || candles.length === 0) return candles
  const volume = Number.isFinite(tradedUsd) && tradedUsd > 0 ? tradedUsd : 0
  const span = CANDLE_MS[timeframe]
  const openedAt = Math.floor(at / span) * span
  const last = candles.at(-1)
  if (last !== undefined && !isPlausiblePrice(price, last.close)) return candles
  if (last !== undefined && openedAt < last.openedAt) return candles
  if (last !== undefined && last.openedAt === openedAt) {
    return [...candles.slice(0, -1), { ...last, high: Math.max(last.high, price), low: Math.min(last.low, price), close: price, volumeUsd: last.volumeUsd + volume }]
  }
  return [...candles, { openedAt, open: price, high: price, low: price, close: price, volumeUsd: volume }]
}

/** Campur dua candle pada waktu yang sama. `t` 0 memakai `from`, 1 memakai `to`. */
export const tweenCandle = (from: Candle, to: Candle, t: number): Candle => {
  const u = Math.min(1, Math.max(0, t))
  const mix = (start: number, end: number) => start + (end - start) * u
  const open = to.open
  const close = mix(from.close, to.close)
  return {
    openedAt: to.openedAt,
    open,
    high: Math.max(open, close, mix(from.high, to.high)),
    low: Math.min(open, close, mix(from.low, to.low)),
    close,
    volumeUsd: mix(from.volumeUsd, to.volumeUsd)
  }
}
