/** Satu wallet bisa masuk beberapa golongan sekaligus, misalnya whale yang juga top trader. */
export type TraderKind = "kol" | "smart-money" | "whale" | "top-trader" | "exchange"

export interface Trader {
  readonly address: string
  /** Nama akun di X, Pump.fun, dan sejenisnya, atau nama bursa. */
  readonly name: string | null
  readonly twitter: string | null
  readonly kinds: ReadonlyArray<TraderKind>
}

export interface Trade {
  readonly id: string
  readonly side: "buy" | "sell"
  readonly trader: Trader
  readonly valueUsd: number
  readonly amount: number
  readonly tradedAt: number
  readonly signature: string
}

/**
 * Wallet milik aplikasi yang membayar gas untuk penggunanya, dan nama aplikasinya.
 * Jupiter sering mencatat pembayar gas ini sebagai trader.
 */
const FEE_PAYERS: ReadonlyMap<string, string> = new Map([["AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51", "FOMO"]])
export const feePayerApp = (address: string): string | null => FEE_PAYERS.get(address) ?? null

/** Trader asli satu transaksi. Null bila transaksinya terbaca tapi tradernya tidak bisa dipastikan. */
export interface TradeOwner {
  readonly signature: string
  readonly trader: string | null
}

/** Transaksi yang gagal dibaca tidak ada di hasilnya, jadi bisa dicoba lagi. */
export type FindTraders = (signatures: ReadonlyArray<string>, signal: AbortSignal) => Promise<ReadonlyArray<TradeOwner>>

/** Harga satu token saat trade itu terjadi. Null bila jumlah tokennya nol. */
export const tradePrice = ({ amount, valueUsd }: Pick<Trade, "amount" | "valueUsd">): number | null => (amount > 0 ? valueUsd / amount : null)

/** Suplai jarang berubah, jadi suplai sekarang dipakai untuk trade lama, sama seperti di grafik. */
export const tradeMarketCap = (trade: Pick<Trade, "amount" | "valueUsd">, supply: number | null): number | null => {
  const priceUsd = tradePrice(trade)
  return priceUsd === null || supply === null ? null : priceUsd * supply
}

/** Hasil satu wallet pada satu token sejak pertama kali membelinya. */
export interface TopTrader {
  readonly trader: Trader
  readonly pnlUsd: number
  readonly pnlPct: number
  readonly boughtUsd: number
  readonly soldUsd: number
  /** Porsi yang sudah dijual dari semua yang dibeli. Null bila tokennya tidak didapat dari membeli. */
  readonly soldPct: number | null
}

/** Golongan yang gerakannya layak diberi alert. */
export const WATCHED_KINDS = ["kol", "smart-money", "whale"] as const satisfies ReadonlyArray<TraderKind>
export type WatchedKind = typeof WATCHED_KINDS[number]

export const sumBySide = (trades: ReadonlyArray<Trade>): Record<Trade["side"], number> => {
  const total = { buy: 0, sell: 0 }
  for (const { side, valueUsd } of trades) total[side] += valueUsd
  return total
}

/** Trade yang sudah dilihat dalam satu pemantauan. `key` berganti saat token atau batas nilainya berganti. */
export interface Watch {
  readonly key: string
  readonly seen: ReadonlySet<string>
  /** Waktu trade terbaru saat pemantauan dimulai. */
  readonly since: number
}

const MAX_SEEN = 500

/**
 * Pembacaan pertama hanya menjadi titik awal. Trade yang lebih tua dari titik itu
 * tetap bukan kabar baru walau baru muncul, misalnya karena nama KOL-nya terlambat terbaca.
 */
export const observe = (previous: Watch | null, key: string, trades: ReadonlyArray<Trade>): { readonly watch: Watch; readonly fresh: ReadonlyArray<Trade> } => {
  const ids = trades.map(({ id }) => id)
  if (previous?.key !== key) {
    return { watch: { key, seen: new Set(ids), since: Math.max(0, ...trades.map(({ tradedAt }) => tradedAt)) }, fresh: [] }
  }
  return {
    watch: { ...previous, seen: new Set([...previous.seen, ...ids].slice(-MAX_SEEN)) },
    fresh: trades.filter(({ id, tradedAt }) => !previous.seen.has(id) && tradedAt >= previous.since)
  }
}
