import type { PoolAssessment, Verdict } from "../../domain/Assessment.ts"
import type { RadarHit } from "../../domain/Radar.ts"
import { words, type Words } from "../../domain/Words.ts"

export type Direction = "asc" | "desc"

interface Sort {
  readonly label: Words
  /** Arah saat kolom pertama kali dipilih. */
  readonly first: Direction
  /** `null` berarti datanya tidak ada; pool itu selalu di urutan terakhir. */
  readonly read: (assessment: PoolAssessment) => number | string | null
}

const VERDICT_RANK: Record<Verdict, number> = { layak: 3, pantau: 2, lewati: 1, hindari: 0 }

export const hourFee = ({ pool }: PoolAssessment): number =>
  pool.pace.find(({ timeframe }) => timeframe === "1h")?.feeTvlPct ?? 0

const priceChange = ({ pool }: PoolAssessment): number | null => {
  const prices = pool.day.priceTrend.filter((price) => price > 0)
  const [first, last] = [prices[0], prices.at(-1)]
  return first === undefined || last === undefined || prices.length < 2 ? null : last / first - 1
}

export const SORTS = {
  verdict: { label: words("Verdict", "Verdict"), first: "desc", read: ({ verdict }) => VERDICT_RANK[verdict] },
  score: { label: words("Skor", "Score"), first: "desc", read: ({ score }) => score },
  feeDay: { label: words("Fee/TVL 24j", "Fee/TVL 24h"), first: "desc", read: ({ pool }) => pool.day.feeTvlPct },
  feeHour: { label: words("Fee/TVL 1j", "Fee/TVL 1h"), first: "desc", read: hourFee },
  net: { label: words("Hasil LP", "LP return"), first: "desc", read: ({ estimate }) => estimate?.netPct ?? null },
  tvl: { label: words("TVL", "TVL"), first: "desc", read: ({ pool }) => pool.tvl },
  volume: { label: words("Volume 24j", "Volume 24h"), first: "desc", read: ({ pool }) => pool.day.volume },
  traders: { label: words("Trader", "Traders"), first: "desc", read: ({ pool }) => pool.day.uniqueTraders },
  price: { label: words("Harga 24j", "Price 24h"), first: "desc", read: priceChange },
  marketCap: { label: words("Market cap", "Market cap"), first: "desc", read: ({ pool }) => pool.base.marketCap },
  created: { label: words("Waktu dibuat", "Created"), first: "desc", read: ({ pool }) => pool.createdAt },
  name: { label: words("Nama pool", "Pool name"), first: "asc", read: ({ pool }) => pool.name }
} as const satisfies Record<string, Sort>

export type SortKey = keyof typeof SORTS
export const SORT_KEYS = Object.keys(SORTS) as ReadonlyArray<SortKey>

/** Kriteria yang dipilih beserta arahnya. Kosong berarti urutan bawaan dari server. */
export type Sorting<K extends string> = Readonly<Partial<Record<K, Direction>>>

export const toggleSort = <K extends string>(sorting: Sorting<K>, key: K, first: Direction): Sorting<K> => {
  if (sorting[key] === undefined) return { ...sorting, [key]: first }
  const { [key]: _, ...rest } = sorting
  return rest as Sorting<K>
}

export const flipSort = <K extends string>(sorting: Sorting<K>, key: K): Sorting<K> => ({ ...sorting, [key]: sorting[key] === "asc" ? "desc" : "asc" })

/** Untuk judul kolom yang tombolnya hanya satu: tambah, balik arah, lalu lepas. */
export const cycleSort = <K extends string>(sorting: Sorting<K>, key: K, first: Direction): Sorting<K> =>
  sorting[key] === first ? flipSort(sorting, key) : toggleSort(sorting, key, first)

/** Pilihan tersimpan bisa berasal dari versi lama, jadi yang tidak dikenal dibuang. */
export const parseSorting = <K extends string>(saved: string | null, keys: ReadonlyArray<K>): Sorting<K> => {
  try {
    const entries = Object.entries(JSON.parse(saved ?? "{}") ?? {})
    return Object.fromEntries(entries.filter(([key, direction]) => keys.includes(key as K) && (direction === "asc" || direction === "desc"))) as Sorting<K>
  } catch {
    return {} as Sorting<K>
  }
}

const compareValues = (x: number | string | null, y: number | string | null, direction: Direction): number => {
  if (x === null || y === null) return Number(x === null) - Number(y === null)
  const order = typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y)) : x - y
  return direction === "asc" ? order : -order
}

interface RadarSort {
  readonly label: Words
  readonly first: Direction
  readonly read: (hit: RadarHit) => number | null
}

export const RADAR_SORTS = {
  volume: { label: words("Volume", "Volume"), first: "desc", read: ({ pulse }) => pulse.volume },
  fee: { label: words("Fee", "Fees"), first: "desc", read: ({ pulse }) => pulse.fee },
  feeTvl: { label: words("Fee/TVL", "Fee/TVL"), first: "desc", read: ({ pulse }) => pulse.feeTvlPct },
  lpReturn: { label: SORTS.net.label, first: "desc", read: ({ assessment }) => SORTS.net.read(assessment) },
  positions: { label: words("LP baru", "New LPs"), first: "desc", read: ({ pulse }) => pulse.positionsCreated },
  traders: { label: words("Trader", "Traders"), first: "desc", read: ({ pulse }) => pulse.uniqueTraders },
  net: { label: words("Setoran", "Net in"), first: "desc", read: ({ pulse }) => pulse.netDeposits },
  tvl: { label: words("TVL", "TVL"), first: "desc", read: ({ assessment }) => assessment.pool.tvl },
  score: { label: words("Skor", "Score"), first: "desc", read: ({ assessment }) => assessment.score },
  created: { label: words("Waktu dibuat", "Created"), first: "desc", read: ({ assessment }) => assessment.pool.createdAt }
} as const satisfies Record<string, RadarSort>

export type RadarSortKey = keyof typeof RADAR_SORTS
export const RADAR_SORT_KEYS = Object.keys(RADAR_SORTS) as ReadonlyArray<RadarSortKey>

type Reader<A> = { readonly read: (item: A) => number | string | null }

/**
 * Tiap kriteria memberi peringkat, lalu peringkatnya dijumlahkan, supaya persen dan dolar punya bobot yang sama
 * dan yang bagus di semua kriteria naik ke atas. Peringkat yang sama tetap memakai urutan asal.
 */
const sortByRank = <A, K extends string>(items: ReadonlyArray<A>, sorts: Readonly<Record<K, Reader<A>>>, sorting: Sorting<K>): ReadonlyArray<A> => {
  const totals = new Map(items.map((item) => [item, 0]))
  for (const key of Object.keys(sorting) as Array<K>) {
    const { read } = sorts[key]
    const ranks = new Map<number | string | null, number>()
    items.map(read).toSorted((x, y) => compareValues(x, y, sorting[key] ?? "desc")).forEach((value, i) => {
      if (!ranks.has(value)) ranks.set(value, i)
    })
    for (const item of items) totals.set(item, (totals.get(item) ?? 0) + (ranks.get(read(item)) ?? 0))
  }
  return items.toSorted((a, b) => (totals.get(a) ?? 0) - (totals.get(b) ?? 0))
}

export const sortHits = (hits: ReadonlyArray<RadarHit>, sorting: Sorting<RadarSortKey>): ReadonlyArray<RadarHit> =>
  sortByRank(hits, RADAR_SORTS, sorting)

export const sortPools = (pools: ReadonlyArray<PoolAssessment>, sorting: Sorting<SortKey>): ReadonlyArray<PoolAssessment> =>
  sortByRank(pools, SORTS, sorting)
