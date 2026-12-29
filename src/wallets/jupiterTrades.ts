import { feePayerApp, type FindTraders, isInGroup, type Ownership, type TopTrader, type Trade, type TradeOwners, type Trader, type TraderKind, type WalletPosition, WATCHED_KINDS, type WatchedGroup, type WatchedKind, type WalletRelays } from "../domain/Trade.ts"
import { withWhale } from "../domain/WalletSize.ts"
import { getJson } from "./jupiterApi.ts"
import type { Priority } from "./jupiterPace.ts"
import { tradeStream, type WireTrade } from "./jupiterStream.ts"
import { ownLabelOf, readOwnLabels } from "./ownLabels.ts"
import { readTotals, totalOf } from "./walletTotals.ts"

const SHOWN_TOP_TRADERS = 20

export interface WireIdentity {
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

export const CATEGORIES: Record<WatchedKind, string> = { kol: "influencer", "smart-money": "smartMoney", whale: "whale" }

/**
 * Jupiter pernah melabeli wallet bursa sebagai "influencer", jadi bursa selalu
 * menang dan KOL wajib punya akun X yang tertaut, sama seperti di laporan holder.
 */
const jupiterTrader = (address: string, categories: ReadonlyArray<string>, identity: WireIdentity | null): Trader => {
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

/** Catatan sendiri menang atas klaim Jupiter, termasuk KOL tanpa akun X. Bursa tetap menang. */
export const toTrader = (address: string, categories: ReadonlyArray<string>, identity: WireIdentity | null): Trader => {
  const trader = jupiterTrader(address, categories, identity)
  const label = ownLabelOf(address)
  if (label === null || trader.kinds.includes("exchange")) return trader
  return {
    ...trader,
    name: label.name,
    twitter: label.twitter ?? trader.twitter,
    avatar: label.avatar,
    emoji: label.emoji,
    kinds: trader.kinds.includes(label.kind) ? trader.kinds : [...trader.kinds, label.kind]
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
export const readIdentities = async (addresses: ReadonlyArray<string>, signal: AbortSignal) => {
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

/** RPC gratis hanya menyimpan transaksi beberapa hari terakhir. Yang lebih lama tidak akan pernah terbaca, sesering apa pun dicoba. */
const OLD_MS = 2 * 86_400_000
/** Bisa juga RPC-nya sedang gangguan, jadi sesekali dicoba lagi. */
const UNREADABLE_MS = 10 * 60_000
let unreadable = { before: 0, until: 0 }
const isUnreadable = ({ timestamp }: WireTrade): boolean => Date.now() < unreadable.until && Date.parse(timestamp) <= unreadable.before

/** Yang sedang dibaca tidak diminta dua kali. */
const asking = new Set<string>()

export const readOwners = async (mint: string, txs: ReadonlyArray<WireTrade>, findTraders: FindTraders, signal: AbortSignal, limit = MAX_OWNER_READS): Promise<void> => {
  if (owners.size > MAX_OWNERS) owners.clear()
  const keyOf = (signature: string) => `${mint}:${signature}`
  const times = new Map(txs.filter((tx) => !isUnreadable(tx)).map(({ timestamp, txHash }) => [txHash, Date.parse(timestamp)]))
  const unknown = [...times.keys()].filter((signature) => !owners.has(keyOf(signature)) && !asking.has(keyOf(signature))).slice(0, limit)
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(OWNERS_TIMEOUT_MS)])
  const batches = Array.from({ length: Math.ceil(unknown.length / OWNERS_PER_READ) }, (_, i) => unknown.slice(i * OWNERS_PER_READ, (i + 1) * OWNERS_PER_READ))
  for (const signature of unknown) asking.add(keyOf(signature))
  const reads = await Promise.allSettled(batches.map((batch) => findTraders(mint, batch, deadline)))
  for (const signature of unknown) asking.delete(keyOf(signature))
  signal.throwIfAborted()
  reads.forEach((read, i) => {
    const found = read.status === "fulfilled" ? read.value : []
    for (const { buyer, seller, signature } of found) owners.set(keyOf(signature), { buyer, seller })
    const old = (batches[i] ?? []).filter((signature) => Date.now() - (times.get(signature) ?? Infinity) > OLD_MS)
    if (old.length === 0 || found.some(({ signature }) => old.includes(signature))) return
    const newest = Math.max(...old.map((signature) => times.get(signature) ?? 0))
    unreadable = { before: Math.max(newest, Date.now() < unreadable.until ? unreadable.before : 0), until: Date.now() + UNREADABLE_MS }
  })
}

/** Null bila belum dibaca atau tidak bisa dipastikan. */
export const ownerOf = (mint: string, { txHash, type }: WireTrade): string | null =>
  owners.get(`${mint}:${txHash}`)?.[type === "buy" ? "buyer" : "seller"] ?? null

/**
 * Jupiter mencatat pembayar gas sebagai trader, padahal bisa jadi itu aplikasi atau
 * perantara. Trade-nya dipindahkan ke wallet yang benar-benar menerima atau melepas tokennya.
 */
const withRealTrader = (mint: string, tx: WireTrade): { readonly tx: WireTrade; readonly ownership: Ownership } => {
  const found = owners.get(`${mint}:${tx.txHash}`)
  if (found === undefined) return { tx, ownership: isUnreadable(tx) ? "unknown" : "unread" }
  const owner = tx.type === "buy" ? found.buyer : found.seller
  if (owner === null) return { tx, ownership: "unknown" }
  return { tx: owner === tx.traderAddress ? tx : { ...tx, traderAddress: owner, walletCategories: [] }, ownership: "confirmed" }
}

/** Jupiter selalu memberi paling banyak 30 trade per halaman. */
const PAGE = 30
const MAX_PAGES_PER_READ = 5

export interface TradePage {
  readonly txs: ReadonlyArray<WireTrade>
  readonly nextCursor?: string
}

interface TradeQuery {
  readonly minUsd?: number
  readonly traderAddress?: string
  readonly kinds?: ReadonlyArray<WatchedKind>
  readonly isOldestFirst?: boolean
}

/** `validPosition` membuang bot arbitrase dan sandwich. */
export const readPage = (mint: string, { isOldestFirst = false, kinds = [], minUsd = 0, traderAddress }: TradeQuery, signal: AbortSignal, cursor?: string, priority?: Priority): Promise<TradePage> =>
  getJson<TradePage>(`/v2/txs/${mint}`, {
    limit: String(PAGE),
    validPosition: "true",
    ...(isOldestFirst ? { dir: "asc" } : {}),
    ...(kinds.length === 0 ? {} : { categories: kinds.map((kind) => CATEGORIES[kind]).join(",") }),
    ...(traderAddress === undefined ? {} : { traderAddress }),
    ...(minUsd === 0 ? {} : { minUsdVolume: String(minUsd) }),
    ...(cursor === undefined ? {} : { cursor })
  }, signal, priority)

const matches = ({ kinds = [], minUsd = 0, traderAddress }: TradeQuery) => (tx: WireTrade): boolean =>
  tx.usdVolume >= minUsd
  && (traderAddress === undefined || tx.traderAddress === traderAddress)
  && (kinds.length === 0 || kinds.some((kind) => tx.walletCategories?.includes(CATEGORIES[kind])))

export const mergeTrades = (...pages: ReadonlyArray<ReadonlyArray<WireTrade>>): ReadonlyArray<WireTrade> =>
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
const readFeed = async (mint: string, query: TradeQuery, depth: number, signal: AbortSignal, firstPages = MAX_PAGES_PER_READ): Promise<Feed> => {
  const key = JSON.stringify([mint, query, depth])
  let known = feeds.get(key)
  const maxPages = known === undefined ? firstPages : MAX_PAGES_PER_READ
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
  while ((pages === 0 && !isJoined) || (nextCursor !== undefined && txs.length < depth && pages < maxPages)) {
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

const ownedTrades = async (mint: string, recorded: ReadonlyArray<WireTrade>, findTraders: FindTraders, signal: AbortSignal, maxWaitMs?: number) => {
  const reading = readOwners(mint, recorded, findTraders, signal)
  await (maxWaitMs === undefined ? reading : Promise.race([reading.catch(() => {}), new Promise((resolve) => setTimeout(resolve, maxWaitMs))]))
  const owned = recorded.map((tx) => withRealTrader(mint, tx))
  return { owned, identityOf: await readIdentities(owned.map(({ tx }) => tx.traderAddress), signal) }
}

/**
 * 30 trade terbaru dari semua DEX. `onWallets` memberi tahu wallet yang tercatat sebelum pemiliknya
 * diperiksa, supaya datanya bisa mulai dibaca. Hampir semuanya memang pemilik aslinya.
 */
export const readTrades = async (mint: string, findTraders: FindTraders, signal: AbortSignal, onWallets: (addresses: ReadonlyArray<string>) => void = () => {}): Promise<ReadonlyArray<Trade>> => {
  await readOwnLabels(signal)
  const { txs } = await readFeed(mint, {}, PAGE, signal)
  onWallets(txs.map(({ traderAddress }) => traderAddress).filter((address) => feePayerApp(address) === null))
  const { identityOf, owned } = await ownedTrades(mint, txs, findTraders, signal)
  return toTrades(owned, identityOf)
}

const WALLET_DEPTH = 150
/** Sisanya dilanjutkan di pembacaan berikutnya, supaya trade terbarunya cepat tampil. */
const WALLET_FIRST_PAGES = 2
/** Setelah ini trade-nya tampil dulu, dan hasil pemeriksaan pemiliknya menyusul. */
const WALLET_OWNERS_WAIT_MS = 200

export interface WalletTrades {
  readonly trades: ReadonlyArray<Trade>
  /** False bila masih ada trade yang lebih tua. */
  readonly isComplete: boolean
  /** Trade-nya melebihi batas baca, jadi riwayatnya tidak akan pernah lengkap. */
  readonly isTooLong: boolean
  /** Masih ada halaman yang akan dibaca, atau pemilik trade yang belum diperiksa. */
  readonly isReading: boolean
}

/** Trade satu wallet, termasuk yang lewat perantaranya. */
export const readWalletTrades = async (mint: string, wallet: string, { relays, signatures }: WalletRelays, findTraders: FindTraders, signal: AbortSignal): Promise<WalletTrades> => {
  await readOwnLabels(signal)
  const readOf = (traderAddress: string) => readFeed(mint, { traderAddress }, WALLET_DEPTH, signal, WALLET_FIRST_PAGES)
  // Perantara yang gagal dibaca dicoba lagi berikutnya, tanpa menahan trade milik wallet ini sendiri.
  const [own, ...relayed] = await Promise.all([readOf(wallet), ...relays.map((relay) => readOf(relay).catch(() => null))])
  const mine = signatures === null ? null : new Set(signatures)
  const viaRelays = relayed.flatMap((feed) => feed?.txs ?? []).filter(({ txHash }) => mine === null || mine.has(txHash))
  const { identityOf, owned } = await ownedTrades(mint, mergeTrades(own.txs, viaRelays), findTraders, signal, WALLET_OWNERS_WAIT_MS)
  return {
    trades: toTrades(owned.filter(({ tx }) => tx.traderAddress === wallet), identityOf),
    isComplete: own.isComplete,
    isTooLong: !own.isComplete && own.txs.length >= WALLET_DEPTH,
    isReading: owned.some(({ ownership }) => ownership === "unread")
      || [own, ...relayed].some((feed) => feed === null || (feed.nextCursor !== undefined && feed.txs.length < WALLET_DEPTH))
  }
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
  await readOwnLabels(signal)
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
  await readOwnLabels(signal)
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
