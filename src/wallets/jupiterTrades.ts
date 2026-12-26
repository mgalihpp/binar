import { feePayerApp, type FindTraders, isInGroup, type Ownership, type TopTrader, type Trade, type TradeOwners, type Trader, type TraderKind, type WalletPosition, WATCHED_KINDS, type WatchedGroup, type WatchedKind } from "../domain/Trade.ts"
import { withWhale } from "../domain/WalletSize.ts"
import { getJson } from "./jupiterApi.ts"
import { tradeStream, type WireTrade } from "./jupiterStream.ts"
import { readTotals, totalOf } from "./walletTotals.ts"

const SHOWN_TOP_TRADERS = 20

interface WireIdentity {
  readonly label: string | null
  readonly categoryId: string | null
  readonly usernames: Readonly<Record<string, { readonly username: string } | null>>
  readonly tags: ReadonlyArray<string>
}

interface WirePnl {
  readonly totalPnl: number
  readonly totalPnlPercentage: number
  readonly boughtValue: number
  readonly soldValue: number
  readonly boughtAmount: number
  readonly soldAmount: number
}

const CATEGORIES: Record<WatchedKind, string> = { kol: "influencer", "smart-money": "smartMoney", whale: "whale" }

/**
 * Jupiter pernah melabeli wallet bursa sebagai "influencer", jadi bursa selalu
 * menang dan KOL wajib punya akun X yang tertaut, sama seperti di laporan holder.
 */
export const toTrader = (address: string, categories: ReadonlyArray<string>, identity: WireIdentity | null): Trader => {
  // Tag dan untung pembayar gas adalah gabungan trade banyak orang.
  if (feePayerApp(address) !== null) return { address, name: null, twitter: null, kinds: [] }
  if (identity?.categoryId === "CEX") return { address, name: identity.label, twitter: null, kinds: ["exchange"] }
  const usernames = identity?.usernames ?? {}
  const twitter = usernames["twitter"]?.username ?? null
  const claimed = new Set([...categories, ...identity?.tags ?? []])
  const kinds: ReadonlyArray<readonly [TraderKind, boolean]> = [
    ["kol", claimed.has("influencer") && twitter !== null],
    ["smart-money", claimed.has("smartMoney")],
    ["whale", claimed.has("whale")],
    ["top-trader", claimed.has("topPnl")]
  ]
  return {
    address,
    name: twitter ?? Object.values(usernames).find((account) => account?.username)?.username ?? identity?.label ?? null,
    twitter,
    kinds: kinds.flatMap(([kind, isMember]) => (isMember ? [kind] : []))
  }
}

export const toTrades = (
  owned: ReadonlyArray<{ readonly tx: WireTrade; readonly ownership: Ownership }>,
  identityOf: (address: string) => WireIdentity | null
): ReadonlyArray<Trade> =>
  owned.flatMap(({ ownership, tx: { actionId, amount, timestamp, traderAddress, txHash, type, usdVolume, walletCategories = [] } }): ReadonlyArray<Trade> => {
    if (type !== "buy" && type !== "sell") return []
    const trader = toTrader(traderAddress, walletCategories, identityOf(traderAddress))
    return [{
      id: actionId,
      side: type,
      trader: ownership === "confirmed" ? withWhale(trader, totalOf(traderAddress)) : { ...trader, kinds: [] },
      valueUsd: usdVolume,
      amount,
      tradedAt: Date.parse(timestamp),
      signature: txHash,
      ownership
    }]
  })

const mostProfitable = (pnl: Readonly<Record<string, WirePnl>>): ReadonlyArray<readonly [string, WirePnl]> =>
  Object.entries(pnl).filter(([address, { totalPnl }]) => totalPnl > 0 && feePayerApp(address) === null).sort(([, a], [, b]) => b.totalPnl - a.totalPnl)

export const toTopTraders = (
  ranked: ReadonlyArray<readonly [string, WirePnl]>,
  identityOf: (address: string) => WireIdentity | null
): ReadonlyArray<TopTrader> =>
  ranked.map(([address, { boughtAmount, boughtValue, soldAmount, soldValue, totalPnl, totalPnlPercentage }]) => ({
    trader: withWhale(toTrader(address, [], identityOf(address)), totalOf(address)),
    pnlUsd: totalPnl,
    pnlPct: totalPnlPercentage,
    boughtUsd: boughtValue,
    soldUsd: soldValue,
    soldPct: boughtAmount > 0 ? Math.min(100, (soldAmount / boughtAmount) * 100) : null
  }))

const identities = new Map<string, WireIdentity | null>()
/** Bot Telegram bisa berjalan berminggu-minggu. */
const MAX_IDENTITIES = 5_000
const IDENTITIES_PER_READ = 50

/** Identitas jarang berubah, jadi tiap wallet cukup ditanyakan sekali. Kegagalannya tidak boleh menahan daftar trade. */
const readIdentities = async (addresses: ReadonlyArray<string>, signal: AbortSignal) => {
  if (identities.size > MAX_IDENTITIES) identities.clear()
  const unknown = [...new Set(addresses)].filter((address) => !identities.has(address))
  const batches = Array.from({ length: Math.ceil(unknown.length / IDENTITIES_PER_READ) }, (_, i) => unknown.slice(i * IDENTITIES_PER_READ, (i + 1) * IDENTITIES_PER_READ))
  await Promise.allSettled(batches.map(async (batch) => {
    const found = await getJson<{ identities: Readonly<Record<string, WireIdentity>> }>("/v1/wallets/identities", { addresses: batch.join(",") }, signal)
    for (const address of batch) identities.set(address, found.identities[address] ?? null)
  }))
  signal.throwIfAborted()
  return (address: string): WireIdentity | null => identities.get(address) ?? null
}

/** Kuncinya mint dan signature, karena satu transaksi bisa memperdagangkan beberapa token. */
const owners = new Map<string, TradeOwners>()
const MAX_OWNERS = 5_000
/** Pembacaan yang lambat tidak boleh menahan daftar trade. Sisanya terisi pada pembacaan berikutnya. */
const OWNERS_TIMEOUT_MS = 3_000
/** Kelompok kecil, supaya satu transaksi yang lambat tidak membuang hasil yang lain. */
const OWNERS_PER_READ = 5
/** Selebihnya menunggu pembacaan berikutnya, supaya antreannya tidak habis waktu semua. */
const MAX_OWNER_READS = 90

const readOwners = async (mint: string, txs: ReadonlyArray<WireTrade>, findTraders: FindTraders, signal: AbortSignal): Promise<void> => {
  if (owners.size > MAX_OWNERS) owners.clear()
  const unknown = [...new Set(txs.map(({ txHash }) => txHash))].filter((signature) => !owners.has(`${mint}:${signature}`)).slice(0, MAX_OWNER_READS)
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(OWNERS_TIMEOUT_MS)])
  const batches = Array.from({ length: Math.ceil(unknown.length / OWNERS_PER_READ) }, (_, i) => unknown.slice(i * OWNERS_PER_READ, (i + 1) * OWNERS_PER_READ))
  const reads = await Promise.allSettled(batches.map((batch) => findTraders(mint, batch, deadline)))
  signal.throwIfAborted()
  for (const read of reads) {
    if (read.status === "rejected") continue
    for (const { buyer, seller, signature } of read.value) owners.set(`${mint}:${signature}`, { buyer, seller })
  }
}

/**
 * Jupiter mencatat pembayar gas sebagai trader, padahal bisa jadi itu aplikasi atau
 * perantara. Trade-nya dipindahkan ke wallet yang benar-benar menerima atau melepas tokennya.
 */
const withRealTrader = (mint: string, tx: WireTrade): { readonly tx: WireTrade; readonly ownership: Ownership } => {
  const found = owners.get(`${mint}:${tx.txHash}`)
  if (found === undefined) return { tx, ownership: "unread" }
  const owner = tx.type === "buy" ? found.buyer : found.seller
  if (owner === null) return { tx, ownership: "unknown" }
  return { tx: owner === tx.traderAddress ? tx : { ...tx, traderAddress: owner, walletCategories: [] }, ownership: "confirmed" }
}

/** Jupiter selalu memberi paling banyak 30 trade per halaman. */
const PAGE = 30
const MAX_PAGES_PER_READ = 5

interface TradePage {
  readonly txs: ReadonlyArray<WireTrade>
  readonly nextCursor?: string
}

interface TradeQuery {
  readonly minUsd?: number
  readonly traderAddress?: string
  readonly kinds?: ReadonlyArray<WatchedKind>
}

/** `validPosition` membuang bot arbitrase dan sandwich. */
const readPage = (mint: string, { kinds = [], minUsd = 0, traderAddress }: TradeQuery, signal: AbortSignal, cursor?: string): Promise<TradePage> =>
  getJson<TradePage>(`/v2/txs/${mint}`, {
    limit: String(PAGE),
    validPosition: "true",
    ...(kinds.length === 0 ? {} : { categories: kinds.map((kind) => CATEGORIES[kind]).join(",") }),
    ...(traderAddress === undefined ? {} : { traderAddress }),
    ...(minUsd === 0 ? {} : { minUsdVolume: String(minUsd) }),
    ...(cursor === undefined ? {} : { cursor })
  }, signal)

const matches = ({ kinds = [], minUsd = 0, traderAddress }: TradeQuery) => (tx: WireTrade): boolean =>
  tx.usdVolume >= minUsd
  && (traderAddress === undefined || tx.traderAddress === traderAddress)
  && (kinds.length === 0 || kinds.some((kind) => tx.walletCategories?.includes(CATEGORIES[kind])))

const mergeTrades = (...pages: ReadonlyArray<ReadonlyArray<WireTrade>>): ReadonlyArray<WireTrade> =>
  [...new Map(pages.flat().map((tx) => [tx.actionId, tx])).values()].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))

/** Trade berurutan tanpa celah, dari yang terbaru. */
interface Feed {
  readonly txs: ReadonlyArray<WireTrade>
  /** Kelanjutan ke trade yang lebih tua. Kosong bila sudah habis atau sudah cukup. */
  readonly nextCursor: string | undefined
  /** Semua trade sejak awal sudah terbaca. */
  readonly isComplete: boolean
  /** Kapan REST terakhir ditanya, dan waktu trade terbaru di jawabannya. */
  readonly restAt: number
  readonly restNewestAt: number
}

const overlaps = (page: TradePage, { txs }: Feed): boolean => {
  const ids = new Set(txs.map(({ actionId }) => actionId))
  return page.txs.some(({ actionId }) => ids.has(actionId))
}

const feeds = new Map<string, Feed>()
const MAX_FEEDS = 50

/** Selama WebSocket mengirim semua trade, REST cukup ditanya sesekali untuk memastikan tidak ada yang terlewat. */
const RECHECK_MS = 30_000
/** Sebelum isi WebSocket pernah dicocokkan, REST tetap ditanya sesering tanpa WebSocket. */
const UNVERIFIED_RECHECK_MS = 5_000

/** Setiap pembacaan mengambil yang baru, lalu menambah yang lebih tua sampai `depth`. */
const readFeed = async (mint: string, query: TradeQuery, depth: number, signal: AbortSignal): Promise<Feed> => {
  const key = JSON.stringify([mint, query, depth])
  let known = feeds.get(key)
  let live = known === undefined ? null : tradeStream.since(mint, known.restAt)
  let { restAt, restNewestAt } = known ?? { restAt: 0, restNewestAt: 0 }
  let txs: ReadonlyArray<WireTrade> = []
  let nextCursor: string | undefined
  let isJoined = false
  let pages = 0
  const join = (feed: Feed) => {
    isJoined = true
    txs = mergeTrades(txs, live?.txs.filter(matches(query)) ?? [], feed.txs)
    nextCursor = feed.nextCursor
  }
  if (known !== undefined && live !== null && Date.now() - restAt < (live.isVerified ? RECHECK_MS : UNVERIFIED_RECHECK_MS)) join(known)
  while ((pages === 0 && !isJoined) || (nextCursor !== undefined && txs.length < depth && pages < MAX_PAGES_PER_READ)) {
    const askedAt = Date.now()
    const page = await readPage(mint, query, signal, nextCursor)
    pages += 1
    txs = mergeTrades(txs, page.txs)
    nextCursor = page.nextCursor
    if (isJoined) continue
    if (pages === 1) {
      // Label golongan bisa ditambahkan Jupiter belakangan ke trade lama, jadi hanya bacaan tanpa golongan yang dicocokkan.
      const fresh = live === null || query.kinds !== undefined ? [] : page.txs.filter(({ timestamp }) => Date.parse(timestamp) > restNewestAt)
      if (!tradeStream.verify(mint, fresh)) {
        // Yang tersimpan ikut memuat trade dari WebSocket yang ternyata bolong.
        known = undefined
        live = null
      }
      restAt = askedAt
      restNewestAt = Math.max(0, ...page.txs.map(({ timestamp }) => Date.parse(timestamp)))
    }
    if (known !== undefined && (live !== null || overlaps(page, known))) join(known)
  }
  const wasCut = txs.length > depth
  const feed: Feed = {
    txs: txs.slice(0, depth),
    nextCursor: wasCut ? undefined : nextCursor,
    isComplete: !wasCut && nextCursor === undefined && (!isJoined || known?.isComplete === true || known?.nextCursor !== undefined),
    restAt,
    restNewestAt
  }
  if (feeds.size >= MAX_FEEDS) feeds.clear()
  feeds.set(key, feed)
  return feed
}

const ownedTrades = async (mint: string, recorded: ReadonlyArray<WireTrade>, findTraders: FindTraders, signal: AbortSignal) => {
  await readOwners(mint, recorded, findTraders, signal)
  const owned = recorded.map((tx) => withRealTrader(mint, tx))
  return { owned, identityOf: await readIdentities(owned.map(({ tx }) => tx.traderAddress), signal) }
}

/** 30 trade terbaru dari semua DEX. */
export const readTrades = async (mint: string, findTraders: FindTraders, signal: AbortSignal): Promise<ReadonlyArray<Trade>> => {
  const { identityOf, owned } = await ownedTrades(mint, (await readFeed(mint, {}, PAGE, signal)).txs, findTraders, signal)
  return toTrades(owned, identityOf)
}

const WALLET_DEPTH = 150

export interface WalletTrades {
  readonly trades: ReadonlyArray<Trade>
  /** False bila masih ada trade yang lebih tua. */
  readonly isComplete: boolean
}

/** Trade satu wallet, termasuk yang lewat perantaranya. */
export const readWalletTrades = async (mint: string, wallet: string, relays: ReadonlyArray<string>, findTraders: FindTraders, signal: AbortSignal): Promise<WalletTrades> => {
  const [own, ...relayed] = await Promise.all([wallet, ...relays].map((traderAddress) => readFeed(mint, { traderAddress }, WALLET_DEPTH, signal)))
  const { identityOf, owned } = await ownedTrades(mint, mergeTrades(own?.txs ?? [], ...relayed.map(({ txs }) => txs)), findTraders, signal)
  return { trades: toTrades(owned.filter(({ tx }) => tx.traderAddress === wallet), identityOf), isComplete: own?.isComplete ?? false }
}

/** Sebanyak ini trade terakhir yang diperiksa untuk mencari satu golongan. */
export const GROUP_DEPTH = 240
/** Pembacaan total aset yang lambat dilanjutkan di pembacaan berikutnya. */
const TOTALS_WAIT_MS = 2_500

export interface GroupScan {
  /** Trade yang pemilik dan golongannya sudah pasti, dari semua golongan. */
  readonly checked: ReadonlyArray<Trade>
  /** Trade yang masih harus diperiksa. */
  readonly remaining: number
  /** Waktu trade tertua yang masih harus diperiksa. */
  readonly oldestPendingAt: number | null
  /** Masih ada trade lama yang belum diambil sampai kedalaman yang diminta. */
  readonly hasMore: boolean
  /** Trade yang total aset pemiliknya tidak bisa dihitung Jupiter, jadi tidak pasti whale atau trader biasa. */
  readonly unsized: number
  /** Jumlah trade terakhir yang ditelusuri, dan waktu yang tertua. */
  readonly depth: number
  readonly since: number | null
}

/**
 * Label Jupiter menempel di pembayar gas, jadi menyaring lewat Jupiter saja melewatkan
 * orang yang trading lewat perantara. Trade terakhir ikut diperiksa satu per satu.
 */
export const scanGroup = async (
  mint: string,
  { depth, groups, minUsd }: { readonly groups: ReadonlyArray<WatchedGroup>; readonly minUsd: number; readonly depth: number },
  findTraders: FindTraders,
  signal: AbortSignal
): Promise<GroupScan> => {
  const kinds = WATCHED_KINDS.filter((kind) => groups.includes(kind))
  // Trader biasa baru pasti setelah terbukti bukan whale.
  const needsTotals = groups.includes("whale") || groups.includes("regular")
  const [labelled, recent] = await Promise.all([kinds.length === 0 ? { txs: [] } : readFeed(mint, { kinds, minUsd }, PAGE, signal), readFeed(mint, { minUsd }, depth, signal)])
  const recorded = mergeTrades(recent.txs, labelled.txs).filter(({ type }) => type === "buy" || type === "sell")
  const { identityOf, owned } = await ownedTrades(mint, recorded, findTraders, signal)
  const wallets = owned.flatMap(({ ownership, tx }) => (ownership === "confirmed" ? [tx.traderAddress] : []))
  if (needsTotals) await Promise.race([readTotals(wallets), new Promise((resolve) => setTimeout(resolve, TOTALS_WAIT_MS))])
  signal.throwIfAborted()
  const settled = owned.filter(({ ownership, tx: { traderAddress } }) =>
    ownership === "unknown" || (ownership === "confirmed" && identities.has(traderAddress) && (!needsTotals || totalOf(traderAddress) !== undefined)))
  const oldest = recent.txs.at(-1)
  const trades = toTrades(settled, identityOf)
  const checked = trades.filter((trade) => !needsTotals || totalOf(trade.trader.address) !== null || !isInGroup(["regular"])(trade))
  const pending = owned.filter((trade) => !settled.includes(trade)).map(({ tx }) => Date.parse(tx.timestamp))
  return {
    checked,
    unsized: trades.length - checked.length,
    remaining: pending.length,
    oldestPendingAt: pending.length === 0 ? null : Math.min(...pending),
    hasMore: recent.nextCursor !== undefined && recent.txs.length < depth,
    depth: recent.txs.length, since: oldest === undefined ? null : Date.parse(oldest.timestamp)
  }
}

/** Trade yang terus gagal dibaca tidak boleh membuat pencarian berjalan selamanya. */
const MAX_SEARCH_MS = 3 * 60_000

/** Selesai berarti semua trade yang sudah ada saat pencarian dimulai sudah diperiksa. Trade yang baru masuk tidak ditunggu. */
export const isSearchDone = ({ hasMore, oldestPendingAt }: Pick<GroupScan, "hasMore" | "oldestPendingAt">, startedAt: number, now: number): boolean =>
  now - startedAt >= MAX_SEARCH_MS || (!hasMore && (oldestPendingAt === null || oldestPendingAt > startedAt))

export const readTopTraders = async (mint: string, signal: AbortSignal): Promise<ReadonlyArray<TopTrader>> => {
  const { holderPnl } = await getJson<{ holderPnl: Readonly<Record<string, WirePnl>> }>("/v1/top-pnl-per-asset", { assetId: mint }, signal)
  const ranked = mostProfitable(holderPnl).slice(0, SHOWN_TOP_TRADERS)
  return toTopTraders(ranked, await readIdentities(ranked.map(([address]) => address), signal))
}

interface WirePosition extends WirePnl {
  readonly totalBuys: number
  readonly totalSells: number
  readonly averageCost: number
  readonly realizedPnl: number
  readonly unrealizedPnl: number
}

export interface WalletSummary {
  /** Kosong bila wallet ini tidak punya riwayat jual beli token itu. */
  readonly position?: WalletPosition
}

export const readWalletSummary = async (mint: string, address: string, signal: AbortSignal): Promise<WalletSummary> => {
  if (feePayerApp(address) !== null) return {}
  const pnl = await getJson<Readonly<Record<string, Readonly<Record<string, { readonly pnl?: WirePosition | null }>>>>>("/v1/pnl", { addresses: address, assetIds: mint }, signal)
  const position = pnl[address]?.[mint]?.pnl
  return {
    ...(position ? {
      position: {
        buys: position.totalBuys,
        sells: position.totalSells,
        boughtUsd: position.boughtValue,
        soldUsd: position.soldValue,
        averageCostUsd: position.averageCost,
        realizedUsd: position.realizedPnl,
        unrealizedUsd: position.unrealizedPnl,
        totalUsd: position.totalPnl,
        totalPct: position.totalPnlPercentage,
        isEstimate: false
      }
    } : {})
  }
}
