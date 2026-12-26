import { feePayerApp, type FindTraders, type TopTrader, type Trade, type Trader, type TraderKind, type WatchedKind } from "../domain/Trade.ts"

/** Dipakai web Jupiter sendiri dan boleh dibaca dari browser, tapi belum ada di dokumentasinya. */
const DATA_API = "https://datapi.jup.ag"
const SHOWN_TOP_TRADERS = 20

interface WireTrade {
  readonly actionId: string
  readonly type: string
  readonly traderAddress: string
  readonly txHash: string
  readonly usdVolume: number
  readonly amount: number
  readonly timestamp: string
  readonly walletCategories?: ReadonlyArray<string>
}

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

export const toTrades = (wire: ReadonlyArray<WireTrade>, identityOf: (address: string) => WireIdentity | null): ReadonlyArray<Trade> =>
  wire.flatMap(({ actionId, amount, timestamp, traderAddress, txHash, type, usdVolume, walletCategories = [] }): ReadonlyArray<Trade> =>
    type === "buy" || type === "sell"
      ? [{
        id: actionId,
        side: type,
        trader: toTrader(traderAddress, walletCategories, identityOf(traderAddress)),
        valueUsd: usdVolume,
        amount,
        tradedAt: Date.parse(timestamp),
        signature: txHash
      }]
      : []
  )

const mostProfitable = (pnl: Readonly<Record<string, WirePnl>>): ReadonlyArray<readonly [string, WirePnl]> =>
  Object.entries(pnl).filter(([address, { totalPnl }]) => totalPnl > 0 && feePayerApp(address) === null).sort(([, a], [, b]) => b.totalPnl - a.totalPnl)

export const toTopTraders = (
  ranked: ReadonlyArray<readonly [string, WirePnl]>,
  identityOf: (address: string) => WireIdentity | null
): ReadonlyArray<TopTrader> =>
  ranked.map(([address, { boughtAmount, boughtValue, soldAmount, soldValue, totalPnl, totalPnlPercentage }]) => ({
    trader: toTrader(address, [], identityOf(address)),
    pnlUsd: totalPnl,
    pnlPct: totalPnlPercentage,
    boughtUsd: boughtValue,
    soldUsd: soldValue,
    soldPct: boughtAmount > 0 ? Math.min(100, (soldAmount / boughtAmount) * 100) : null
  }))

const getJson = async <A>(path: string, params: Readonly<Record<string, string>>, signal: AbortSignal): Promise<A> => {
  const response = await fetch(`${DATA_API}${path}?${new URLSearchParams(params)}`, { signal })
  if (!response.ok) throw new Error(String(response.status))
  return await response.json() as A
}

const identities = new Map<string, WireIdentity | null>()
/** Bot Telegram bisa berjalan berminggu-minggu. */
const MAX_IDENTITIES = 5_000

/** Identitas jarang berubah, jadi tiap wallet cukup ditanyakan sekali. Kegagalannya tidak boleh menahan daftar trade. */
const readIdentities = async (addresses: ReadonlyArray<string>, signal: AbortSignal) => {
  if (identities.size > MAX_IDENTITIES) identities.clear()
  const unknown = [...new Set(addresses)].filter((address) => !identities.has(address))
  if (unknown.length > 0) {
    try {
      const found = await getJson<{ identities: Readonly<Record<string, WireIdentity>> }>("/v1/wallets/identities", { addresses: unknown.join(",") }, signal)
      for (const address of unknown) identities.set(address, found.identities[address] ?? null)
    } catch {
      signal.throwIfAborted()
    }
  }
  return (address: string): WireIdentity | null => identities.get(address) ?? null
}

const owners = new Map<string, string | null>()
const MAX_OWNERS = 5_000
/** Pembacaan yang lambat tidak boleh menahan daftar trade. Sisanya terisi pada pembacaan berikutnya. */
const OWNERS_TIMEOUT_MS = 3_000
/** Kelompok kecil, supaya satu transaksi yang lambat tidak membuang hasil yang lain. */
const OWNERS_PER_READ = 5

/** Mengganti pembayar gas dengan trader aslinya. Golongannya ikut dibuang karena milik pembayar gas. */
const withRealTraders = async (txs: ReadonlyArray<WireTrade>, findTraders: FindTraders, signal: AbortSignal): Promise<ReadonlyArray<WireTrade>> => {
  const sponsored = txs.filter(({ traderAddress }) => feePayerApp(traderAddress) !== null)
  if (owners.size > MAX_OWNERS) owners.clear()
  const unknown = [...new Set(sponsored.map(({ txHash }) => txHash))].filter((signature) => !owners.has(signature))
  if (unknown.length > 0) {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(OWNERS_TIMEOUT_MS)])
    const batches = Array.from({ length: Math.ceil(unknown.length / OWNERS_PER_READ) }, (_, i) => unknown.slice(i * OWNERS_PER_READ, (i + 1) * OWNERS_PER_READ))
    const reads = await Promise.allSettled(batches.map((batch) => findTraders(batch, deadline)))
    signal.throwIfAborted()
    for (const read of reads) {
      if (read.status === "rejected") continue
      for (const { signature, trader } of read.value) owners.set(signature, trader)
    }
  }
  return txs.map((tx) => {
    const trader = feePayerApp(tx.traderAddress) === null ? null : owners.get(tx.txHash) ?? null
    return trader === null ? tx : { ...tx, traderAddress: trader, walletCategories: [] }
  })
}

export interface TradeFilter {
  /** Kosong berarti semua wallet. */
  readonly kinds: ReadonlyArray<WatchedKind>
  readonly minUsd: number
  /** Hanya trade milik satu wallet. */
  readonly trader?: string
}

/** 30 trade terbaru dari semua DEX. `validPosition` membuang bot arbitrase dan sandwich. */
export const readTrades = async (mint: string, { kinds, minUsd, trader }: TradeFilter, findTraders: FindTraders, signal: AbortSignal): Promise<ReadonlyArray<Trade>> => {
  const { txs: recorded } = await getJson<{ txs: ReadonlyArray<WireTrade> }>(`/v2/txs/${mint}`, {
    limit: "30",
    validPosition: "true",
    ...(kinds.length === 0 ? {} : { categories: kinds.map((kind) => CATEGORIES[kind]).join(",") }),
    ...(trader === undefined ? {} : { traderAddress: trader }),
    ...(minUsd === 0 ? {} : { minUsdVolume: String(minUsd) })
  }, signal)
  const txs = await withRealTraders(recorded, findTraders, signal)
  const trades = toTrades(txs, await readIdentities(txs.map(({ traderAddress }) => traderAddress), signal))
  return kinds.length === 0 ? trades : trades.filter((trade) => kinds.some((kind) => trade.trader.kinds.includes(kind)))
}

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
}

export interface WalletSummary {
  /** Kosong bila wallet ini tidak punya riwayat jual beli token itu. */
  readonly position?: WalletPosition
}

/** Nilai semua aset wallet dalam USD. Jupiter hanya melayani satu wallet per permintaan. */
export const readWalletTotal = async (address: string, signal: AbortSignal): Promise<number | null> => {
  const totals = await getJson<Readonly<Record<string, { readonly balanceValue: number }>>>("/v1/balance/value", { address }, signal)
  return totals[address]?.balanceValue ?? null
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
        totalPct: position.totalPnlPercentage
      }
    } : {})
  }
}
