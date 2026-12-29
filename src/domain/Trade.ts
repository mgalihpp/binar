/** Satu wallet bisa masuk beberapa golongan sekaligus, misalnya whale yang juga top trader. */
export type TraderKind = "kol" | "smart-money" | "whale" | "top-trader" | "exchange"

export interface Trader {
  readonly address: string
  /** Nama akun di X, Pump.fun, dan sejenisnya, atau nama bursa. */
  readonly name: string | null
  readonly twitter: string | null
  readonly kinds: ReadonlyArray<TraderKind>
  /** Foto profil X dari label sendiri. Kosong bila tidak ada. */
  readonly avatar?: string | null
  /** Emoji catatan sendiri, dipakai bila fotonya tidak ada. */
  readonly emoji?: string | null
}

/** Hasil pemeriksaan pemilik trade di Solana. "unread" akan diperiksa lagi, "unknown" memang tidak bisa dipastikan. */
export type Ownership = "confirmed" | "unknown" | "unread"

export interface Trade {
  readonly id: string
  readonly side: "buy" | "sell"
  readonly trader: Trader
  readonly valueUsd: number
  readonly amount: number
  readonly tradedAt: number
  readonly signature: string
  /** Trader hanya boleh diberi golongan bila "confirmed". */
  readonly ownership: Ownership
}

/**
 * Wallet milik aplikasi yang membayar gas untuk penggunanya, dan nama aplikasinya.
 * Jupiter sering mencatat pembayar gas ini sebagai trader.
 */
const FEE_PAYERS: ReadonlyMap<string, string> = new Map([["AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51", "FOMO"]])
export const feePayerApp = (address: string): string | null => FEE_PAYERS.get(address) ?? null

/** Pemegang token yang bertambah atau berkurang di satu transaksi. Null bila tidak bisa dipastikan. */
export interface TradeOwners {
  readonly buyer: string | null
  readonly seller: string | null
}

export interface SignedOwners extends TradeOwners {
  readonly signature: string
}

/** Transaksi yang gagal dibaca tidak ada di hasilnya, jadi bisa dicoba lagi. */
export type FindTraders = (mint: string, signatures: ReadonlyArray<string>, signal: AbortSignal) => Promise<ReadonlyArray<SignedOwners>>

/** Perantara yang pernah membeli atau menjual token ini untuk satu wallet. */
export interface WalletRelays {
  readonly relays: ReadonlyArray<string>
  /** Semua transaksi token ini di wallet itu, supaya trade perantara untuk orang lain tidak ikut diperiksa. Null bila terlalu banyak. */
  readonly signatures: ReadonlyArray<string> | null
}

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

/** Riwayat satu wallet pada satu token. */
export interface WalletPosition {
  readonly buys: number
  readonly sells: number
  readonly boughtUsd: number
  readonly soldUsd: number
  readonly averageCostUsd: number
  readonly realizedUsd: number
  readonly unrealizedUsd: number
  readonly totalUsd: number
  readonly totalPct: number
  /** Ada sedikit selisih antara riwayat trade dan sisa tokennya. */
  readonly isEstimate: boolean
}

/** Selisih di atas ini membuat hasilnya hanya perkiraan. */
const EXACT = .001
/** Selisih di atas ini membuat untung ruginya tidak layak ditampilkan. */
const MAX_UNEXPLAINED = .02

/**
 * Untung rugi dari daftar trade satu wallet. Null bila beli dikurangi jual tidak
 * cocok dengan sisa tokennya, karena berarti ada trade atau transfer yang tidak tercatat.
 */
export const positionFromTrades = (
  trades: ReadonlyArray<Pick<Trade, "side" | "amount" | "valueUsd">>,
  heldAmount: number,
  priceUsd: number
): WalletPosition | null => {
  const sum = (side: Trade["side"]) => trades.filter((trade) => trade.side === side)
    .reduce((total, { amount, valueUsd }) => ({ count: total.count + 1, amount: total.amount + amount, usd: total.usd + valueUsd }), { count: 0, amount: 0, usd: 0 })
  const bought = sum("buy")
  const sold = sum("sell")
  const unexplained = Math.abs(bought.amount - sold.amount - heldAmount) / bought.amount
  if (bought.amount <= 0 || bought.usd <= 0 || unexplained > MAX_UNEXPLAINED) return null
  const averageCostUsd = bought.usd / bought.amount
  const realizedUsd = sold.usd - sold.amount * averageCostUsd
  const unrealizedUsd = heldAmount * (priceUsd - averageCostUsd)
  const totalUsd = realizedUsd + unrealizedUsd
  return {
    buys: bought.count,
    sells: sold.count,
    boughtUsd: bought.usd,
    soldUsd: sold.usd,
    averageCostUsd,
    realizedUsd,
    unrealizedUsd,
    totalUsd,
    totalPct: (totalUsd / bought.usd) * 100,
    isEstimate: unexplained > EXACT
  }
}

/** Golongan yang gerakannya layak diberi alert. */
export const WATCHED_KINDS = ["kol", "smart-money", "whale"] as const satisfies ReadonlyArray<TraderKind>
export type WatchedKind = typeof WATCHED_KINDS[number]

/** Trader biasa adalah siapa pun di luar golongan lain dan bukan bursa. */
export const WATCHED_GROUPS = [...WATCHED_KINDS, "regular"] as const
export type WatchedGroup = typeof WATCHED_GROUPS[number]

export const isInGroup = (groups: ReadonlyArray<WatchedGroup>) => ({ ownership, trader: { kinds } }: Pick<Trade, "ownership" | "trader">): boolean =>
  ownership === "confirmed" && groups.some((group) =>
    group === "regular" ? !kinds.includes("exchange") && !WATCHED_KINDS.some((kind) => kinds.includes(kind)) : kinds.includes(group))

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
    watch: { ...previous, seen: new Set([...[...previous.seen].filter((id) => !ids.includes(id)), ...ids].slice(-MAX_SEEN)) },
    fresh: trades.filter(({ id, tradedAt }) => !previous.seen.has(id) && tradedAt >= previous.since)
  }
}
