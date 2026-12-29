import { feePayerApp, type FindTraders, type Trader, WATCHED_KINDS, type WatchedKind } from "../domain/Trade.ts"
import { withWhale } from "../domain/WalletSize.ts"
import { tradeStream, type WireTrade } from "./jupiterStream.ts"
import { CATEGORIES, mergeTrades, ownerOf, readIdentities, readOwners, readPage, toTrader, type TradePage, type WireIdentity } from "./jupiterTrades.ts"
import { ownLabelOf, ownLabels, readOwnLabels } from "./ownLabels.ts"
import { totalOf } from "./walletTotals.ts"

/** Trade receh dilewati, supaya bot yang trading ratusan kali tidak memenuhi riwayat. */
export const HISTORY_MIN_USD = 100
/** Per arah. Selebihnya dibiarkan bolong, karena jatah permintaan ke Jupiter dipakai bersama daftar trade. */
const MAX_PAGES = 10
/** Trade baru datang lewat WebSocket. API hanya memastikan tidak ada yang terlewat. */
const REFRESH_MS = 30_000
/** Selama WebSocket putus, atau untuk token yang trade-nya tidak dikirim lengkap. */
const REFRESH_WITHOUT_STREAM_MS = 10_000
const MAX_CACHED = 20
/** Satu jawaban yang lambat tidak boleh menahan yang sudah datang. */
const WAIT_MS = 1_000
const RECHECK_MS = 100
/** Pemeriksaan perantara mengalah pada daftar trade, yang memakai RPC yang sama. */
const OWNERS_PER_STEP = 10

type Side = "early" | "recent"

interface Edge {
  /** Trade terdalam yang sudah dibaca dari arah ini. */
  readonly at: number
  readonly cursor: string | undefined
  readonly pages: number
}

/** Riwayat satu golongan, dibaca dari trade pertama dan dari yang terbaru sampai keduanya bertemu. */
interface KindHistory {
  readonly txs: ReadonlyArray<WireTrade>
  readonly early: Edge | null
  readonly recent: Edge | null
  readonly hasMet: boolean
  /** Hanya dari API, karena trade dari WebSocket tidak membuktikan yang sebelumnya sudah lengkap. */
  readonly newestAt: number
  readonly refreshedAt: number
}

const UNREAD: KindHistory = { txs: [], early: null, recent: null, hasMet: false, newestAt: 0, refreshedAt: 0 }

type Histories = Record<WatchedKind, KindHistory> & { labelled: KindHistory }
const cached = new Map<string, Histories>()
const UNREAD_KINDS: Histories = { kol: UNREAD, "smart-money": UNREAD, whale: UNREAD, labelled: UNREAD }

const timesOf = ({ txs }: TradePage): ReadonlyArray<number> => txs.map(({ timestamp }) => Date.parse(timestamp))

/** Batasnya harus terlewati, bukan sekadar sama, karena beberapa trade bisa terjadi di detik yang sama. */
const withPage = (history: KindHistory, side: Side, page: TradePage): KindHistory => {
  const times = timesOf(page)
  const known = history[side]
  const at = side === "early" ? Math.max(known?.at ?? 0, ...times) : Math.min(known?.at ?? Infinity, ...times)
  const edges = { early: history.early, recent: history.recent, [side]: { at, cursor: page.nextCursor, pages: (known?.pages ?? 0) + 1 } }
  return {
    ...history,
    ...edges,
    txs: mergeTrades(history.txs, page.txs),
    newestAt: Math.max(history.newestAt, ...times),
    hasMet: history.hasMet || page.nextCursor === undefined || (edges.early !== null && edges.recent !== null && edges.early.at > edges.recent.at)
  }
}

/** Halaman terbaru yang tidak menyambung ke trade yang sudah dikenal meninggalkan celah yang harus dibaca mundur. */
const withRefresh = (history: KindHistory, page: TradePage, refreshedAt: number): KindHistory => {
  const next = { ...history, txs: mergeTrades(history.txs, page.txs), newestAt: Math.max(history.newestAt, ...timesOf(page)), refreshedAt }
  const oldest = Math.min(Infinity, ...timesOf(page))
  if (page.nextCursor === undefined) return { ...next, hasMet: true }
  if (oldest < history.newestAt) return next
  return {
    ...next,
    hasMet: false,
    early: history.hasMet ? { at: history.newestAt, cursor: undefined, pages: 0 } : history.early,
    recent: { at: oldest, cursor: page.nextCursor, pages: 1 }
  }
}

const canContinue = (edge: Edge | null): boolean => edge === null || (edge.cursor !== undefined && edge.pages < MAX_PAGES)
const isSettled = ({ early, hasMet, recent }: KindHistory): boolean => hasMet || (!canContinue(early) && !canContinue(recent))

type HistoryKey = WatchedKind | "labelled"

const isLabelled = ({ traderAddress }: WireTrade): boolean => ownLabelOf(traderAddress) !== null

/** Batas halaman mengikuti semua trade, tapi yang disimpan hanya wallet dari catatan sendiri. */
const keepLabelled = (history: KindHistory): KindHistory => ({ ...history, txs: history.txs.filter(isLabelled) })

const readKind = async (mint: string, kind: HistoryKey, histories: Histories, signal: AbortSignal): Promise<void> => {
  if (kind === "labelled" && ownLabels().size === 0) {
    histories.labelled = { ...UNREAD, hasMet: true }
    return
  }
  const read = (side: Side, cursor?: string, isFirst = false) =>
    readPage(mint, { ...(kind === "labelled" ? {} : { kinds: [kind] }), minUsd: HISTORY_MIN_USD, isOldestFirst: side === "early" }, signal, cursor, isFirst ? "shown" : "later")
  const store = (history: KindHistory): KindHistory => (kind === "labelled" ? keepLabelled(history) : history)
  const extend = async (side: Side) => {
    const edge = histories[kind][side]
    if (histories[kind].hasMet || !canContinue(edge)) return
    const page = await read(side, edge?.cursor, edge === null)
    // Pembacaan lain bisa sudah memajukan batas ini selagi halamannya diambil.
    if (histories[kind][side] !== edge) return
    histories[kind] = store({ ...withPage(histories[kind], side, page), ...(side === "recent" && edge === null ? { refreshedAt: Date.now() } : {}) })
  }
  const refresh = async () => {
    const { recent, refreshedAt } = histories[kind]
    const everyMs = tradeStream.since(mint, refreshedAt) === null ? REFRESH_WITHOUT_STREAM_MS : REFRESH_MS
    if (recent === null || Date.now() - refreshedAt < everyMs) return
    const askedAt = Date.now()
    const page = await read("recent")
    histories[kind] = store(withRefresh(histories[kind], page, askedAt))
  }
  const reads = await Promise.allSettled([extend("early"), extend("recent"), refresh()])
  const failed = reads.find((result) => result.status === "rejected")
  if (failed !== undefined) throw failed.reason
}

export interface Entrant {
  readonly trader: Trader
  readonly firstAt: number
  /** False bila wallet ini bisa saja sudah masuk lebih awal, di bagian yang belum terbaca. */
  readonly isFirstKnown: boolean
  readonly boughtUsd: number
  readonly soldUsd: number
}

export interface EntrantHistory {
  /** Dari yang paling awal masuk. */
  readonly entrants: ReadonlyArray<Entrant>
  /** Null bila semua trade sudah terbaca. Selain itu, trade di antara kedua waktu ini belum terbaca semua. */
  readonly gap: { readonly from: number; readonly to: number } | null
  readonly isLoading: boolean
}

interface Tally {
  readonly categories: Set<string>
  readonly txs: Map<string, WireTrade>
  isFirstKnown: boolean
}

const tally = (histories: Histories): ReadonlyMap<string, Tally> => {
  const wallets = new Map<string, Tally>()
  for (const { early, hasMet, txs } of Object.values(histories)) {
    for (const tx of txs) {
      if (tx.type !== "buy" && tx.type !== "sell") continue
      const wallet = wallets.get(tx.traderAddress) ?? { categories: new Set(), txs: new Map(), isFirstKnown: false }
      for (const category of tx.walletCategories ?? []) wallet.categories.add(category)
      wallet.txs.set(tx.actionId, tx)
      wallet.isFirstKnown ||= hasMet || (early !== null && Date.parse(tx.timestamp) <= early.at)
      wallets.set(tx.traderAddress, wallet)
    }
  }
  return wallets
}

const sumOf = (txs: ReadonlyArray<WireTrade>, side: string): number => txs.reduce((sum, { type, usdVolume }) => (type === side ? sum + usdVolume : sum), 0)

const toEntrants = (mint: string, wallets: ReadonlyMap<string, Tally>, identityOf: (address: string) => WireIdentity | null): ReadonlyArray<Entrant> =>
  [...wallets].flatMap(([address, wallet]): ReadonlyArray<Entrant> => {
    const txs = [...wallet.txs.values()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
    const [first] = txs
    const trader = withWhale(toTrader(address, [...wallet.categories], identityOf(address)), totalOf(address))
    if (first === undefined || feePayerApp(address) !== null || !WATCHED_KINDS.some((kind) => trader.kinds.includes(kind))) return []
    // Label yang menempel di perantara bukan milik orang yang memegang tokennya.
    if (txs.some((tx) => (ownerOf(mint, tx) ?? address) !== address)) return []
    return [{
      trader,
      firstAt: Date.parse(first.timestamp),
      // Yang jualannya muncul lebih dulu pasti sudah memegang tokennya sebelum itu.
      isFirstKnown: wallet.isFirstKnown && first.type === "buy",
      boughtUsd: sumOf(txs, "buy"),
      soldUsd: sumOf(txs, "sell")
    }]
  }).sort((a, b) => a.firstAt - b.firstAt)

/** Trade dari WebSocket langsung masuk ke riwayat yang sedang tampil. */
export const addLiveTrade = (mint: string, tx: WireTrade): void => {
  const histories = cached.get(mint)
  if (histories === undefined || tx.usdVolume < HISTORY_MIN_USD) return
  for (const kind of WATCHED_KINDS) {
    const { txs } = histories[kind]
    if (!tx.walletCategories?.includes(CATEGORIES[kind]) && !txs.some(({ traderAddress }) => traderAddress === tx.traderAddress)) continue
    histories[kind] = { ...histories[kind], txs: mergeTrades(txs, [tx]) }
  }
  if (!isLabelled(tx) && !histories.labelled.txs.some(({ traderAddress }) => traderAddress === tx.traderAddress)) return
  histories.labelled = { ...histories.labelled, txs: mergeTrades(histories.labelled.txs, [tx]) }
}

export const watchEntrants = (mint: string): () => void => tradeStream.watch(mint, (tx) => addLiveTrade(mint, tx))

const running = new Map<string, { readonly read: Promise<void>; readonly signal: AbortSignal }>()

/** Golongan yang bacaannya masih berjalan tidak diminta dua kali. */
const readOnce = (mint: string, kind: HistoryKey, histories: Histories, signal: AbortSignal): Promise<void> => {
  const key = `${mint}:${kind}`
  const current = running.get(key)
  if (current !== undefined && !current.signal.aborted) return current.read
  const read = readKind(mint, kind, histories, signal).finally(() => {
    if (running.get(key)?.read === read) running.delete(key)
  })
  running.set(key, { read, signal })
  return read
}

/** Selesai begitu semua terbaca, atau begitu ada yang bisa ditampilkan setelah WAIT_MS. */
const settleSoon = async (reads: ReadonlyArray<Promise<void>>, histories: Histories): Promise<ReadonlyArray<PromiseSettledResult<void>>> => {
  let results: ReadonlyArray<PromiseSettledResult<void>> | null = null
  const all = Promise.allSettled(reads).then((settled) => { results = settled })
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, WAIT_MS))])
  while (results === null && Object.values(histories).every(({ txs }) => txs.length === 0)) {
    await Promise.race([all, new Promise((resolve) => setTimeout(resolve, RECHECK_MS))])
  }
  return results ?? []
}

/** Satu langkah: panggilan pertama membaca kedua ujung, berikutnya mengisi bagian tengahnya sambil menambah yang baru. */
export const readEntrants = async (mint: string, findTraders: FindTraders, signal: AbortSignal): Promise<EntrantHistory> => {
  await readOwnLabels(signal)
  if (cached.size >= MAX_CACHED && !cached.has(mint)) cached.clear()
  const isFirstRead = !cached.has(mint)
  const histories = cached.get(mint) ?? { ...UNREAD_KINDS }
  cached.set(mint, histories)
  const reads = await settleSoon([...WATCHED_KINDS, "labelled" as const].map((kind) => readOnce(mint, kind, histories, signal)), histories)
  signal.throwIfAborted()
  const all = Object.values(histories)
  const failed = reads.find((result) => result.status === "rejected")
  if (failed !== undefined && all.every(({ early, recent }) => early === null && recent === null)) throw failed.reason
  const wallets = tally(histories)
  // Satu trade per wallet cukup untuk mengenali perantara. Daftarnya tidak menunggu, dan bacaan pertama mendahulukan daftar trade.
  if (!isFirstRead) void readOwners(mint, [...wallets.values()].flatMap(({ txs }) => [...txs.values()].slice(0, 1)), findTraders, signal, OWNERS_PER_STEP).catch(() => {})
  const unmet = all.filter(({ hasMet }) => !hasMet)
  return {
    entrants: toEntrants(mint, wallets, await readIdentities([...wallets.keys()], signal)),
    gap: unmet.length === 0 ? null : {
      from: Math.min(...unmet.map(({ early }) => early?.at ?? 0)),
      to: Math.max(...unmet.map(({ recent }) => recent?.at ?? Date.now()))
    },
    isLoading: !all.every(isSettled)
  }
}
