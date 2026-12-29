import type { Address } from "@solana/addresses"
import { Cache, Clock, Context, Duration, Effect, Exit, Layer, Option } from "effect"
import { assessPool, compareAssessments, type PoolAssessment } from "../domain/Assessment.ts"
import { closesAt, type PoolCandles } from "../domain/Chart.ts"
import { SourceError, UserInputError } from "../domain/Errors.ts"
import type { MintFacts } from "../domain/Mint.ts"
import type { BinLiquidity, BinPoolState, PoolState, Section, TickPoolState, Verification } from "../domain/OnChain.ts"
import { isCommonQuote, type Pool, type PoolKind, type Timeframe, type TokenInfo } from "../domain/Pool.ts"
import type {
  PoolsResult,
  ScreenFilter,
  ScreenResult,
  TokenBinsPart,
  TokenHoldersPart,
  TokenLpsPart,
  TokenReport,
  TokenSummary
} from "../domain/Report.ts"
import { compareHits, detectSignals, type RadarResult } from "../domain/Radar.ts"
import { isDevHeavy, mintRisks, verifyPool } from "../domain/Risk.ts"
import type { SignedOwners, WalletRelays } from "../domain/Trade.ts"
import type { HolderReport, LpReport, WalletLabel } from "../domain/Wallet.ts"
import { Meteora } from "../meteora/Meteora.ts"
import {
  binArrayAddress,
  binArrayIndex,
  decodeBinArray,
  decodePoolState,
  POOL_STATE_SLICE
} from "../solana/DlmmAccounts.ts"
import { decodeProPoolState, PRO_POOL_STATE_SLICE } from "../solana/DlmmProAccounts.ts"
import { decodeMint } from "../solana/Mints.ts"
import { DLMM_PRO_PROGRAM, DLMM_PROGRAM } from "../solana/programs.ts"
import { SolanaRpc } from "../solana/Rpc.ts"
import { canScanAllHolders, readHolders, readLabelHoldings, readLargestWalletPct, readWalletBalances, tokenAccountOf } from "../wallets/holders.ts"
import { Labels } from "../wallets/Labels.ts"
import { readLiquidityProviders } from "../wallets/liquidityProviders.ts"
import type { WalletBalance } from "../domain/WalletSize.ts"
import { type Words, words } from "../domain/Words.ts"

export const DEFAULT_FILTER: ScreenFilter = { minTvl: 5_000, minVolume: 10_000 }

/** Lebih longgar dari screening biasa supaya pool baru yang masih kecil ikut terpantau. */
const RADAR_FILTER: ScreenFilter = { minTvl: 1_000, minVolume: 3_000 }

const SCREEN_TTL = Duration.seconds(45)
const REPORT_TTL = Duration.seconds(60)
const CHART_TTL = Duration.seconds(30)
const TOKEN_TTL = Duration.seconds(45)
/** Hanya desimal dan program token yang dipakai, dan keduanya tidak pernah berubah. */
const MINT_TTL = Duration.hours(1)
const MAX_POOL_MINT_CACHE = 512
/** Isi transaksi tidak pernah berubah. Batas waktunya hanya untuk membebaskan memori. */
const TRADER_TTL = Duration.hours(24)
const RELAYS_TTL = Duration.seconds(20)
const RELAY_HISTORY = 40
const MAX_WALLET_SIGNATURES = 500
/** Daftar tidak boleh lama tertahan oleh satu token yang lambat dipindai. */
const DEV_CHECK_TIMEOUT = Duration.seconds(10)
const REPORT_POOLS = 10
/** Pool SOL/USDC terbesar di Meteora, acuan harga SOL di masa lalu. */
const SOL_USDC_POOL = "5rCf1DM8LjKTw4YqhnoLcngyZYeNnQqztScTogYHAS6" as Address
const MIN_REPORT_TVL = 100
/** Array bin di kiri dan kanan harga aktif: total 210 bin. */
const NEIGHBOUR_ARRAYS = [-1, 0, 1] as const

type Reads = SolanaRpc | Meteora | Labels

const section = <A>(effect: Effect.Effect<A, SourceError, Reads>): Effect.Effect<Section<A>, never, Reads> =>
  effect.pipe(
    Effect.match({
      onSuccess: (data): Section<A> => ({ status: "ok", data }),
      onFailure: (error): Section<A> => ({ status: "unavailable", reason: error.words })
    })
  )

const unavailable = (reason: Words): Section<never> => ({ status: "unavailable", reason })

const readMints = Effect.fn("readMints")(function*(addresses: ReadonlyArray<Address>) {
  const rpc = yield* SolanaRpc
  const now = yield* Clock.currentTimeMillis
  const { slot, value } = yield* rpc.parsedAccounts(addresses)
  return new Map(addresses.flatMap((address, i): ReadonlyArray<readonly [Address, MintFacts]> => {
    const account = value[i]
    const facts = account ? decodeMint({ address, data: account.data, slot, now }) : null
    return facts === null ? [] : [[address, facts]]
  }))
})

interface PoolReader<S extends PoolState> {
  readonly program: Address
  readonly slice: { readonly offset: number; readonly length: number }
  readonly decode: (address: Address, data: Uint8Array, slot: number) => S | null
}

const BIN_POOL: PoolReader<BinPoolState> = { program: DLMM_PROGRAM, slice: POOL_STATE_SLICE, decode: decodePoolState }
const TICK_POOL: PoolReader<TickPoolState> = { program: DLMM_PRO_PROGRAM, slice: PRO_POOL_STATE_SLICE, decode: decodeProPoolState }

const readStates = Effect.fn("readStates")(function*<S extends PoolState>(
  addresses: ReadonlyArray<Address>,
  { decode, program, slice }: PoolReader<S>
) {
  if (addresses.length === 0) return []
  const rpc = yield* SolanaRpc
  const { slot, value } = yield* rpc.accounts(addresses, slice)
  return addresses.flatMap((address, i): ReadonlyArray<S> => {
    const account = value[i]
    const state = account?.owner === program ? decode(address, account.data, slot) : null
    return state === null ? [] : [state]
  })
})

const readPoolStates = Effect.fn("readPoolStates")(function*(pools: ReadonlyArray<Pool>) {
  const addressesOf = (kind: PoolKind) => pools.filter((pool) => pool.kind === kind).map(({ address }) => address)
  const [bins, ticks] = yield* Effect.all([
    readStates(addressesOf("dlmm"), BIN_POOL),
    readStates(addressesOf("dlmm_pro"), TICK_POOL)
  ], { concurrency: 2 })
  return new Map([...bins, ...ticks].map((state): readonly [Address, PoolState] => [state.address, state]))
})

const mintsToCheck = ({ base, quote }: Pool): ReadonlyArray<Address> =>
  [base.address, quote.address].filter((mint) => !isCommonQuote(mint))

/** Setiap pool dicocokkan dengan akun aslinya di Solana sebelum diberi verdict. */
const readPoolCheck = Effect.fn("readPoolCheck")(function*(pools: ReadonlyArray<Pool>) {
  const now = yield* Clock.currentTimeMillis
  const [mints, states] = yield* Effect.all([
    section(readMints([...new Set(pools.flatMap(mintsToCheck))])),
    section(readPoolStates(pools))
  ], { concurrency: 2 })

  const verify = (pool: Pool): Verification => {
    if (states.status === "unavailable") return { kind: "unavailable", reason: states.reason }
    if (mints.status === "unavailable") return { kind: "unavailable", reason: mints.reason }
    const state = states.data.get(pool.address)
    if (state === undefined) return { kind: "unavailable", reason: words("akun pool tidak terbaca", "pool account could not be read") }
    return mintsToCheck(pool).every((mint) => mints.data.has(mint))
      ? verifyPool(pool, state)
      : { kind: "unavailable", reason: words("akun mint tidak terbaca", "mint account could not be read") }
  }

  return {
    stateOf: (pool: Pool): PoolState | undefined => (states.status === "ok" ? states.data.get(pool.address) : undefined),
    assess: (pool: Pool): PoolAssessment =>
      assessPool({
        pool,
        now,
        verification: verify(pool),
        mints: mints.status === "ok" ? mintsToCheck(pool).flatMap((mint) => mints.data.get(mint) ?? []) : []
      })
  }
})

const readAssessor = (pools: ReadonlyArray<Pool>) => Effect.map(readPoolCheck(pools), ({ assess }) => assess)

/**
 * Porsi dev dari Meteora kadang basi. Satu wallet tidak mungkin memegang lebih
 * dari wallet terbesar yang benar-benar ada di chain.
 */
const capDevBalance = (pool: Pool, largestPct: number): Pool => ({
  ...pool,
  base: { ...pool.base, devBalancePct: Math.min(pool.base.devBalancePct, largestPct) }
})

/** Null bila tidak bisa dipastikan; angka Meteora lalu tetap dipakai supaya token berisiko tidak lolos. */
type LargestWallet = (mint: Address) => Effect.Effect<number | null>

const checkLargestWallet = Effect.fn("checkLargestWallet")(
  function*(mint: Address) {
    const facts = (yield* readMints([mint])).get(mint)
    return facts === undefined ? null : yield* readLargestWalletPct(facts)
  },
  Effect.timeoutOption(DEV_CHECK_TIMEOUT),
  Effect.map(Option.getOrNull),
  Effect.orElseSucceed(() => null)
)

/** Memindai holder semua pool terlalu berat, jadi hanya token yang akan ditolak karena porsi dev yang dicek. */
const readDevCorrection = Effect.fn("readDevCorrection")(function*(pools: ReadonlyArray<Pool>, largestWallet: LargestWallet) {
  const suspects = pools.filter((pool) => isDevHeavy(pool) && canScanAllHolders(pool.base.holders))
  const checked = new Map(yield* Effect.forEach(
    new Set(suspects.map(({ base }) => base.address)),
    (mint) => Effect.map(largestWallet(mint), (largestPct) => [mint, largestPct] as const),
    { concurrency: 4 }
  ))
  return (pool: Pool): Pool => {
    const largestPct = checked.get(pool.base.address) ?? null
    return largestPct === null ? pool : capDevBalance(pool, largestPct)
  }
})

const assessPools = Effect.fn("assessPools")(function*(pools: ReadonlyArray<Pool>, largestWallet: LargestWallet) {
  const [assess, correctDev] = yield* Effect.all(
    [readAssessor(pools), readDevCorrection(pools, largestWallet)],
    { concurrency: 2 }
  )
  return pools.map((pool) => assess(correctDev(pool))).toSorted(compareAssessments)
})

const withHolderEvidence = (pool: Pool, mint: Address, holders: Section<HolderReport>): Pool => {
  if (pool.base.address !== mint || holders.status === "unavailable" || holders.data.method !== "full-scan") return pool
  return capDevBalance(pool, holders.data.wallets[0]?.supplyPct ?? 0)
}

const readBins = Effect.fn("readBins")(function*(pool: Pool, knownState?: BinPoolState) {
  const rpc = yield* SolanaRpc
  const state = knownState ?? (yield* readStates([pool.address], BIN_POOL))[0]
  if (state === undefined) {
    return yield* new SourceError({ source: "solana", reason: "invalid-data", words: words("Akun pool tidak terbaca.", "Couldn't read the pool account.") })
  }
  const indexes = NEIGHBOUR_ARRAYS.map((offset) => binArrayIndex(state.activeBin) + offset)
  const addresses = yield* Effect.promise(() =>
    Promise.all(indexes.map((index) => binArrayAddress(pool.address, index)))
  )
  const { slot, value } = yield* rpc.accounts(addresses)
  const bins = indexes.flatMap((index, i) => {
    const account = value[i]
    return account ? decodeBinArray(account.data, index, pool) : []
  })
  // Pada pool yang base-nya token Y, bin id naik berarti harga turun.
  return {
    activeBin: state.activeBin,
    bins: bins.toSorted((a, b) => a.price - b.price),
    slot
  } satisfies BinLiquidity
})

const tokenIn = (pools: ReadonlyArray<Pool>, mint: Address): TokenInfo | null => {
  for (const { base, quote } of pools) {
    if (base.address === mint) return base
    if (quote.address === mint) return quote
  }
  return null
}

/** Pool dengan likuiditas berarti didahulukan; bila tidak ada, ambil yang TVL-nya terbesar. */
const mainPools = (pools: ReadonlyArray<Pool>): ReadonlyArray<Pool> => {
  const byTvl = pools.toSorted((a, b) => b.tvl - a.tvl)
  const funded = byTvl.filter(({ tvl }) => tvl >= MIN_REPORT_TVL)
  return (funded.length > 0 ? funded : byTvl.slice(0, 1)).slice(0, REPORT_POOLS)
}

/** Alamat pool juga diterima: laporannya untuk token utamanya, dan pool itu selalu ikut dinilai. */
const resolveMint = Effect.fn("resolveMint")(function*(address: Address) {
  const mints = yield* readMints([address])
  const facts = mints.get(address)
  if (facts !== undefined) return { facts, requested: null }
  const meteora = yield* Meteora
  const [pool] = yield* meteora.poolsAt([address])
  const poolFacts = pool === undefined ? undefined : (yield* readMints([pool.base.address])).get(pool.base.address)
  if (pool !== undefined && poolFacts !== undefined) return { facts: poolFacts, requested: pool }
  return yield* new UserInputError({
    words: words("Alamat itu bukan token Solana dan bukan pool Meteora DLMM.", "That address isn't a Solana token or a Meteora DLMM pool.")
  })
})

/** Data token yang sama untuk semua pool-nya. */
const readToken = Effect.fn("readToken")(function*(mint: Address) {
  const meteora = yield* Meteora
  const labelService = yield* Labels
  const [{ matched, pools }, labels] = yield* Effect.all(
    [meteora.poolsOf(mint), section(labelService.forToken(mint))],
    { concurrency: 2 }
  )
  return { matched, pools, labels, token: tokenIn(pools, mint) }
})
type TokenData = Effect.Success<ReturnType<typeof readToken>>

const readInsiders = Effect.fn("readInsiders")(function*(facts: MintFacts, { labels, token }: TokenData) {
  const context = {
    mint: facts,
    priceUsd: token?.priceUsd ?? 0,
    expectedHolders: token?.holders ?? 0,
    labels: labels.status === "ok" ? labels.data : new Map()
  }
  const [holders, labelHoldings] = yield* Effect.all([
    section(readHolders(context)),
    labels.status === "ok" ? section(readLabelHoldings(context)) : Effect.succeed(labels)
  ], { concurrency: 2 })
  return { holders, labelHoldings }
})
type Insiders = Effect.Success<ReturnType<typeof readInsiders>>

interface TokenCache {
  readonly mint: (address: Address) => Effect.Effect<MintFacts | null, SourceError>
  readonly token: (mint: Address) => Effect.Effect<TokenData, SourceError>
  readonly insiders: (mint: Address) => Effect.Effect<Insiders, SourceError | UserInputError>
  readonly knownPoolMint: (address: Address) => Address | undefined
  readonly rememberPoolMint: (pool: Address, mint: Address) => void
}

/** Alamat pool yang sudah diketahui langsung diarahkan ke mint-nya tanpa membuang 1 call RPC + 3 call Meteora. */
const resolveAddress = Effect.fn("resolveAddress")(function*(address: Address, cache: TokenCache) {
  const knownMint = cache.knownPoolMint(address)
  if (knownMint !== undefined) {
    const facts = yield* cache.mint(knownMint)
    if (facts !== null) return { facts, requested: null, requestedAddress: address }
  }
  const facts = yield* cache.mint(address)
  if (facts !== null) return { facts, requested: null, requestedAddress: null }
  const meteora = yield* Meteora
  const [pool] = yield* meteora.poolsAt([address])
  if (pool !== undefined) {
    cache.rememberPoolMint(address, pool.base.address)
    const poolFacts = yield* cache.mint(pool.base.address)
    if (poolFacts !== null) return { facts: poolFacts, requested: pool, requestedAddress: address }
  }
  return yield* new UserInputError({
    words: words("Alamat itu bukan token Solana dan bukan pool Meteora DLMM.", "That address isn't a Solana token or a Meteora DLMM pool.")
  })
})

const NO_POOL_TEXT = () => words("Token ini belum punya pool Meteora DLMM.", "This token has no Meteora DLMM pool yet.")
const NO_PRO_BINS_TEXT = () => words("Peta likuiditas belum tersedia untuk DLMM Pro.", "The liquidity map isn't available for DLMM Pro yet.")
const NO_PRO_LPS_TEXT = () => words("Daftar LP belum tersedia untuk DLMM Pro.", "The LP list isn't available for DLMM Pro yet.")

const readBinsSection = (
  focus: PoolAssessment | null,
  stateOf?: (pool: Pool) => PoolState | undefined
): Effect.Effect<Section<BinLiquidity>, never, Reads> => {
  if (focus === null) return Effect.succeed(unavailable(NO_POOL_TEXT()))
  if (focus.pool.kind === "dlmm_pro") return Effect.succeed(unavailable(NO_PRO_BINS_TEXT()))
  const knownState = stateOf?.(focus.pool)
  return section(readBins(focus.pool, knownState?.kind === "dlmm" ? knownState : undefined))
}

const readLpsSection = (
  focus: PoolAssessment | null,
  labels: Section<ReadonlyMap<Address, WalletLabel>>
): Effect.Effect<Section<LpReport>, never, Reads> => {
  if (focus === null) return Effect.succeed(unavailable(NO_POOL_TEXT()))
  if (focus.pool.kind === "dlmm_pro") return Effect.succeed(unavailable(NO_PRO_LPS_TEXT()))
  return section(readLiquidityProviders(focus.pool.address, labels.status === "ok" ? labels.data : new Map()))
}

const buildContext = Effect.fn("buildContext")(function*(address: Address, cache: TokenCache) {
  const resolved = yield* resolveAddress(address, cache)
  const { facts, requestedAddress } = resolved
  const { labels, matched, pools, token } = yield* cache.token(facts.address)
  let requested = resolved.requested ?? (requestedAddress === null ? null : pools.find((pool) => pool.address === requestedAddress) ?? null)
  if (requested === null && requestedAddress !== null) {
    const meteora = yield* Meteora
    const [fetched] = yield* meteora.poolsAt([requestedAddress])
    requested = fetched ?? null
  }
  const main = mainPools(pools)
  const shown = requested === null || main.some((pool) => pool.address === requested.address) ? main : [...main, requested]
  const pickFocus = (assessed: ReadonlyArray<PoolAssessment>): PoolAssessment | null =>
    assessed.find(({ pool }) => pool.address === requested?.address) ?? assessed[0] ?? null
  const { assess, stateOf } = yield* readPoolCheck(shown)
  const assessed = shown.map(assess).toSorted(compareAssessments)
  const focus = pickFocus(assessed)
  const summary: TokenSummary = {
    generatedAt: yield* Clock.currentTimeMillis,
    mint: facts.address,
    token,
    facts,
    mintRisks: mintRisks(facts, token ?? { symbol: "Token", isVerified: false }),
    poolCount: matched,
    pools: assessed,
    focus
  }
  return { summary, labels, stateOf }
})

const buildReport = Effect.fn("buildReport")(function*(address: Address, cache: TokenCache) {
  const resolved = yield* resolveAddress(address, cache)
  const { facts, requestedAddress } = resolved
  const { labels, matched, pools, token } = yield* cache.token(facts.address)
  let requested = resolved.requested ?? (requestedAddress === null ? null : pools.find((pool) => pool.address === requestedAddress) ?? null)
  if (requested === null && requestedAddress !== null) {
    const meteora = yield* Meteora
    const [fetched] = yield* meteora.poolsAt([requestedAddress])
    requested = fetched ?? null
  }
  const main = mainPools(pools)
  const shown = requested === null || main.some((pool) => pool.address === requested.address) ? main : [...main, requested]
  const pickFocus = (assessed: ReadonlyArray<PoolAssessment>): PoolAssessment | null =>
    assessed.find(({ pool }) => pool.address === requested?.address) ?? assessed[0] ?? null
  const readPool = (focus: PoolAssessment | null, stateOf?: (pool: Pool) => PoolState | undefined) =>
    Effect.all({
      bins: readBinsSection(focus, stateOf),
      lps: readLpsSection(focus, labels)
    }, { concurrency: 2 })
  // Pindaian holder paling lama, jadi bin dan LP dibaca bersamaan untuk calon pool yang ditampilkan.
  const [{ holders, labelHoldings }, { assess, stateOf, candidate, candidateSections }] = yield* Effect.all([
    cache.insiders(facts.address),
    Effect.gen(function*() {
      const { assess, stateOf } = yield* readPoolCheck(shown)
      const candidate = pickFocus(shown.map(assess).toSorted(compareAssessments))
      return { assess, stateOf, candidate, candidateSections: yield* readPool(candidate, stateOf) }
    })
  ], { concurrency: 2 })
  const assessed = shown
    .map((pool) => assess(withHolderEvidence(pool, facts.address, holders)))
    .toSorted(compareAssessments)
  const focus = pickFocus(assessed)
  const { bins, lps } = focus?.pool.address === candidate?.pool.address ? candidateSections : yield* readPool(focus, stateOf)

  return {
    generatedAt: yield* Clock.currentTimeMillis,
    mint: facts.address,
    token,
    facts,
    mintRisks: mintRisks(facts, token ?? { symbol: "Token", isVerified: false }),
    poolCount: matched,
    pools: assessed,
    focus,
    holders,
    labels: labelHoldings,
    bins,
    lps
  } satisfies TokenReport
})

const runScreen = Effect.fn("runScreen")(function*(filter: ScreenFilter, largestWallet: LargestWallet) {
  const meteora = yield* Meteora
  const { matched, pools } = yield* meteora.screen(filter)
  return {
    generatedAt: yield* Clock.currentTimeMillis,
    filter,
    matched,
    scanned: pools.length,
    pools: yield* assessPools(pools, largestWallet)
  } satisfies ScreenResult
})

const readPools = Effect.fn("readPools")(function*(addresses: ReadonlyArray<Address>, largestWallet: LargestWallet) {
  const meteora = yield* Meteora
  const pools = addresses.length === 0 ? [] : yield* meteora.poolsAt(addresses)
  return {
    generatedAt: yield* Clock.currentTimeMillis,
    pools: pools.length === 0 ? [] : yield* assessPools(pools, largestWallet)
  } satisfies PoolsResult
})

const runRadar = Effect.fn("runRadar")(function*(screen: Effect.Effect<ScreenResult, SourceError>) {
  const meteora = yield* Meteora
  const [{ pools }, pulses] = yield* Effect.all(
    [screen, meteora.pulses("30m", { minTvl: RADAR_FILTER.minTvl, minVolume: 0 })],
    { concurrency: 2 }
  )
  const now = yield* Clock.currentTimeMillis
  const hits = pools.flatMap((assessment) => {
    const pulse = pulses.get(assessment.pool.address)
    const signals = pulse === undefined ? [] : detectSignals({ assessment, pulse, now })
    return pulse === undefined || signals.length === 0 ? [] : [{ assessment, pulse, signals }]
  })
  return { generatedAt: now, scanned: pools.length, hits: hits.toSorted(compareHits) } satisfies RadarResult
})

export class Tideonix extends Context.Service<Tideonix, {
  readonly screen: (filter: ScreenFilter) => Effect.Effect<ScreenResult, SourceError>
  /** Pool yang volume atau jumlah LP-nya mendadak jauh di atas biasanya. */
  readonly radar: Effect.Effect<RadarResult, SourceError>
  /** Pool tertentu, termasuk yang terlalu kecil atau sepi untuk masuk screening. */
  readonly pools: (addresses: ReadonlyArray<Address>) => Effect.Effect<PoolsResult, SourceError>
  /** Menerima alamat mint token atau alamat pool DLMM. */
  readonly inspect: (address: Address) => Effect.Effect<TokenReport, SourceError | UserInputError>
  /** Ringkasan cepat token/pool tanpa menunggu scan holder, bin, atau histori LP. */
  readonly summary: (address: Address) => Effect.Effect<TokenSummary, SourceError | UserInputError>
  /** Data holder dan kepemilikan wallet berlabel milik satu token. */
  readonly holders: (address: Address) => Effect.Effect<TokenHoldersPart, SourceError | UserInputError>
  /** Peta likuiditas per bin milik satu pool DLMM. */
  readonly bins: (address: Address) => Effect.Effect<TokenBinsPart, SourceError | UserInputError>
  /** Daftar LP dan skor Smart LP milik satu pool DLMM. */
  readonly lps: (address: Address) => Effect.Effect<TokenLpsPart, SourceError | UserInputError>
  /** Saldo SOL dan sisa token `mint` di tiap wallet. */
  readonly wallets: (mint: Address, addresses: ReadonlyArray<Address>) => Effect.Effect<ReadonlyArray<WalletBalance>, SourceError | UserInputError>
  /** Trader asli di transaksi yang gasnya dibayar aplikasi. Transaksi yang gagal dibaca dilewati. */
  readonly traders: (mint: Address, signatures: ReadonlyArray<string>) => Effect.Effect<ReadonlyArray<SignedOwners>>
  readonly relays: (mint: Address, wallet: Address) => Effect.Effect<WalletRelays, SourceError | UserInputError>
  /** Harga dan volume satu pool. */
  readonly chart: (pool: Pick<Pool, "address" | "kind">, timeframe: Timeframe) => Effect.Effect<PoolCandles, SourceError>
}>()("tideonix/app/Tideonix") {
  static readonly layerWithoutSources = Layer.effect(
    Tideonix,
    Effect.gen(function*() {
      const sources = yield* Effect.context<Reads>()
      // Kegagalan tidak disimpan, supaya percobaan berikutnya langsung mengambil data baru.
      const onlySuccess = (ttl: Duration.Duration) => (exit: Exit.Exit<unknown, unknown>) =>
        Exit.isSuccess(exit) ? ttl : Duration.zero

      const largestWallets = yield* Cache.make({
        lookup: (mint: Address) => checkLargestWallet(mint).pipe(Effect.provideContext(sources)),
        capacity: 64,
        timeToLive: REPORT_TTL
      })
      const screens = yield* Cache.makeWith(
        (key: string) => {
          const [minTvl = 0, minVolume = 0] = key.split(":").map(Number)
          return runScreen({ minTvl, minVolume }, (mint) => Cache.get(largestWallets, mint)).pipe(Effect.provideContext(sources))
        },
        { capacity: 16, timeToLive: onlySuccess(SCREEN_TTL) }
      )
      const poolSets = yield* Cache.makeWith(
        (key: string) =>
          readPools(key.split(",").filter((address) => address !== "") as Array<Address>, (mint) => Cache.get(largestWallets, mint)).pipe(Effect.provideContext(sources)),
        { capacity: 64, timeToLive: onlySuccess(SCREEN_TTL) }
      )
      const tokens = yield* Cache.makeWith(
        (mint: Address) => readToken(mint).pipe(Effect.provideContext(sources)),
        { capacity: 64, timeToLive: onlySuccess(TOKEN_TTL) }
      )
      const reportMints = yield* Cache.makeWith(
        (mint: Address) =>
          readMints([mint]).pipe(
            Effect.map((map) => map.get(mint) ?? null),
            Effect.provideContext(sources)
          ),
        { capacity: 128, timeToLive: (exit) => (Exit.isSuccess(exit) && exit.value !== null ? REPORT_TTL : Duration.zero) }
      )
      const poolMints = new Map<Address, Address>()
      const rememberPoolMint = (pool: Address, mint: Address): void => {
        if (poolMints.size >= MAX_POOL_MINT_CACHE && !poolMints.has(pool)) {
          const oldest = poolMints.keys().next().value
          if (oldest !== undefined) poolMints.delete(oldest)
        }
        poolMints.set(pool, mint)
      }
      // Pindaian holder berat dan sama untuk semua pool, jadi pindah pool tidak mengulanginya.
      const insiders = yield* Cache.makeWith(
        (mint: Address) =>
          Effect.gen(function*() {
            const facts = yield* Cache.get(reportMints, mint)
            if (facts === null) {
              return yield* new UserInputError({
                words: words("Alamat itu bukan token Solana dan bukan pool Meteora DLMM.", "That address isn't a Solana token or a Meteora DLMM pool.")
              })
            }
            return yield* readInsiders(facts, yield* Cache.get(tokens, mint))
          }).pipe(Effect.provideContext(sources)),
        { capacity: 64, timeToLive: onlySuccess(REPORT_TTL) }
      )
      const cache: TokenCache = {
        mint: (address) => Cache.get(reportMints, address),
        token: (mint) => Cache.get(tokens, mint),
        insiders: (mint) => Cache.get(insiders, mint),
        knownPoolMint: (address) => poolMints.get(address),
        rememberPoolMint
      }
      const contexts = yield* Cache.makeWith(
        (address: Address) => buildContext(address, cache).pipe(Effect.provideContext(sources)),
        { capacity: 64, timeToLive: onlySuccess(TOKEN_TTL) }
      )
      const binParts = yield* Cache.makeWith(
        (address: Address) =>
          Effect.gen(function*() {
            const { stateOf, summary } = yield* Cache.get(contexts, address)
            const bins = yield* readBinsSection(summary.focus, stateOf)
            return { pool: summary.focus?.pool.address ?? null, bins } satisfies TokenBinsPart
          }).pipe(Effect.provideContext(sources)),
        { capacity: 64, timeToLive: (exit) => (Exit.isSuccess(exit) && exit.value.bins.status === "ok" ? REPORT_TTL : Duration.zero) }
      )
      const lpParts = yield* Cache.makeWith(
        (address: Address) =>
          Effect.gen(function*() {
            const { labels, summary } = yield* Cache.get(contexts, address)
            const lps = yield* readLpsSection(summary.focus, labels)
            return { pool: summary.focus?.pool.address ?? null, lps } satisfies TokenLpsPart
          }).pipe(Effect.provideContext(sources)),
        { capacity: 64, timeToLive: (exit) => (Exit.isSuccess(exit) && exit.value.lps.status === "ok" ? REPORT_TTL : Duration.zero) }
      )
      const reports = yield* Cache.makeWith(
        (address: Address) => buildReport(address, cache).pipe(Effect.provideContext(sources)),
        { capacity: 64, timeToLive: onlySuccess(REPORT_TTL) }
      )
      const candles = yield* Cache.makeWith(
        (key: string) => {
          const [kind, address, timeframe] = key.split(":") as [PoolKind, Address, Timeframe]
          return Effect.flatMap(Meteora, (meteora) => meteora.candles({ kind, address }, timeframe)).pipe(Effect.provideContext(sources))
        },
        { capacity: 128, timeToLive: onlySuccess(CHART_TTL) }
      )
      const mints = yield* Cache.makeWith(
        (mint: Address) => Effect.map(resolveMint(mint), ({ facts }) => facts).pipe(Effect.provideContext(sources)),
        { capacity: 256, timeToLive: onlySuccess(MINT_TTL) }
      )
      const traders = yield* Cache.makeWith(
        (key: string) => {
          const [mint = "", signature = ""] = key.split(":")
          return Effect.flatMap(SolanaRpc, (rpc) => rpc.tradeOwners(mint as Address, signature)).pipe(Effect.provideContext(sources))
        },
        { capacity: 20_000, timeToLive: onlySuccess(TRADER_TTL) }
      )
      const ownersOf = (mint: Address, signature: string) => Cache.get(traders, `${mint}:${signature}`)
      const relays = yield* Cache.makeWith(
        Effect.fnUntraced(function*(key: string) {
          const [mint, wallet] = key.split(":") as [Address, Address]
          const facts = yield* Cache.get(mints, mint)
          const account = yield* Effect.promise(() => tokenAccountOf(wallet, facts))
          const { found, isComplete } = yield* Effect.flatMap(SolanaRpc, (rpc) => rpc.signatures(account, MAX_WALLET_SIGNATURES))
          const reads = yield* Effect.forEach(found.slice(0, RELAY_HISTORY), (signature) => Effect.option(ownersOf(mint, signature)), { concurrency: 8 })
          const relays = [...new Set(reads.flatMap((read) =>
            Option.isSome(read) && read.value.payer !== null && read.value.payer !== wallet && (read.value.buyer === wallet || read.value.seller === wallet) ? [read.value.payer] : []
          ))]
          return { relays, signatures: relays.length === 0 ? [] : isComplete ? found : null } satisfies WalletRelays
        }, Effect.provideContext(sources)),
        { capacity: 1_000, timeToLive: onlySuccess(RELAYS_TTL) }
      )
      const screen = ({ minTvl, minVolume }: ScreenFilter) => Cache.get(screens, `${minTvl}:${minVolume}`)
      return Tideonix.of({
        screen,
        radar: runRadar(screen(RADAR_FILTER)).pipe(Effect.provideContext(sources)),
        pools: (addresses) => Cache.get(poolSets, addresses.toSorted().join()),
        inspect: (address) => Cache.get(reports, address),
        summary: (address) => Cache.get(contexts, address).pipe(Effect.map(({ summary }) => summary)),
        holders: (address) =>
          Effect.gen(function*() {
            const { facts } = yield* resolveAddress(address, cache)
            const { holders, labelHoldings } = yield* cache.insiders(facts.address)
            return { mint: facts.address, holders, labels: labelHoldings } satisfies TokenHoldersPart
          }).pipe(Effect.provideContext(sources)),
        bins: (address) => Cache.get(binParts, address),
        lps: (address) => Cache.get(lpParts, address),
        wallets: (mint, addresses) =>
          Effect.flatMap(Cache.get(mints, mint), (facts) => readWalletBalances(facts, addresses)).pipe(Effect.provideContext(sources)),
        relays: (mint, wallet) => Cache.get(relays, `${mint}:${wallet}`),
        traders: (mint, signatures) =>
          Effect.forEach(
            signatures,
            (signature) => ownersOf(mint, signature).pipe(
              Effect.match({ onSuccess: ({ buyer, seller }): ReadonlyArray<SignedOwners> => [{ signature, buyer, seller }], onFailure: () => [] })
            ),
            { concurrency: 4 }
          ).pipe(Effect.map((owners) => owners.flat())),
        chart: ({ address, kind }, timeframe) =>
          Effect.all([
            Cache.get(candles, `${kind}:${address}:${timeframe}`),
            Effect.orElseSucceed(Cache.get(candles, `dlmm:${SOL_USDC_POOL}:${timeframe}`), () => [])
          ], { concurrency: 2 }).pipe(Effect.map(([own, sol]) => ({ candles: own, solUsd: closesAt(own, sol) })))
      })
    })
  )

  static readonly layer = Tideonix.layerWithoutSources.pipe(
    Layer.provide([Meteora.layer, SolanaRpc.layer, Labels.layer])
  )
}
