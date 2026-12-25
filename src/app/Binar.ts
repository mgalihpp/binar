import type { Address } from "@solana/addresses"
import { Cache, Clock, Context, Duration, Effect, Exit, Layer } from "effect"
import { assessPool, compareAssessments, type PoolAssessment } from "../domain/Assessment.ts"
import { SourceError, UserInputError } from "../domain/Errors.ts"
import type { MintFacts } from "../domain/Mint.ts"
import type { BinLiquidity, PoolState, Section, Verification } from "../domain/OnChain.ts"
import { isCommonQuote, type Pool, type TokenInfo } from "../domain/Pool.ts"
import type { ScreenFilter, ScreenResult, TokenReport } from "../domain/Report.ts"
import { compareHits, detectSignals, type RadarResult } from "../domain/Radar.ts"
import { mintRisks, verifyPool } from "../domain/Risk.ts"
import type { HolderReport } from "../domain/Wallet.ts"
import { Meteora } from "../meteora/Meteora.ts"
import {
  binArrayAddress,
  binArrayIndex,
  decodeBinArray,
  decodePoolState,
  POOL_STATE_SLICE
} from "../solana/DlmmAccounts.ts"
import { decodeMint } from "../solana/Mints.ts"
import { DLMM_PROGRAM } from "../solana/programs.ts"
import { SolanaRpc } from "../solana/Rpc.ts"
import { readHolders, readLabelHoldings } from "../wallets/holders.ts"
import { Labels } from "../wallets/Labels.ts"
import { readLiquidityProviders } from "../wallets/liquidityProviders.ts"
import { type Words, words } from "../domain/Words.ts"

export const DEFAULT_FILTER: ScreenFilter = { minTvl: 5_000, minVolume: 10_000 }

/** Lebih longgar dari screening biasa supaya pool baru yang masih kecil ikut terpantau. */
const RADAR_FILTER: ScreenFilter = { minTvl: 1_000, minVolume: 3_000 }

const SCREEN_TTL = Duration.seconds(45)
const REPORT_TTL = Duration.seconds(60)
const REPORT_POOLS = 10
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

const readPoolStates = Effect.fn("readPoolStates")(function*(addresses: ReadonlyArray<Address>) {
  const rpc = yield* SolanaRpc
  const { slot, value } = yield* rpc.accounts(addresses, POOL_STATE_SLICE)
  return new Map(addresses.flatMap((address, i): ReadonlyArray<readonly [Address, PoolState]> => {
    const account = value[i]
    const state = account?.owner === DLMM_PROGRAM ? decodePoolState(address, account.data, slot) : null
    return state === null ? [] : [[address, state]]
  }))
})

const mintsToCheck = ({ base, quote }: Pool): ReadonlyArray<Address> =>
  [base.address, quote.address].filter((mint) => !isCommonQuote(mint))

/** Setiap pool dicocokkan dengan akun aslinya di Solana sebelum diberi verdict. */
const readAssessor = Effect.fn("readAssessor")(function*(pools: ReadonlyArray<Pool>) {
  const now = yield* Clock.currentTimeMillis
  const [mints, states] = yield* Effect.all([
    section(readMints([...new Set(pools.flatMap(mintsToCheck))])),
    section(readPoolStates(pools.map(({ address }) => address)))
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

  return (pool: Pool): PoolAssessment =>
      assessPool({
        pool,
        now,
        verification: verify(pool),
        mints: mints.status === "ok" ? mintsToCheck(pool).flatMap((mint) => mints.data.get(mint) ?? []) : []
      })
})

const assessPools = Effect.fn("assessPools")(function*(pools: ReadonlyArray<Pool>) {
  const assess = yield* readAssessor(pools)
  return pools.map(assess).toSorted(compareAssessments)
})

/**
 * Porsi dev dari Meteora kadang basi. Satu wallet tidak mungkin memegang lebih
 * dari wallet terbesar yang benar-benar ada di chain.
 */
const withHolderEvidence = (pool: Pool, mint: Address, holders: Section<HolderReport>): Pool => {
  if (pool.base.address !== mint || holders.status === "unavailable" || holders.data.method !== "full-scan") return pool
  const largestPct = holders.data.wallets[0]?.supplyPct ?? 0
  return { ...pool, base: { ...pool.base, devBalancePct: Math.min(pool.base.devBalancePct, largestPct) } }
}

const readBins = Effect.fn("readBins")(function*(pool: Pool) {
  const rpc = yield* SolanaRpc
  const states = yield* readPoolStates([pool.address])
  const state = states.get(pool.address)
  if (state === undefined) {
    return yield* new SourceError({ source: "solana", reason: "invalid-data", words: words("Akun pool tidak terbaca.", "Pool account could not be read.") })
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
  const pool = yield* meteora.pool(address)
  const poolFacts = pool === null ? undefined : (yield* readMints([pool.base.address])).get(pool.base.address)
  if (pool !== null && poolFacts !== undefined) return { facts: poolFacts, requested: pool }
  return yield* new UserInputError({
    words: words("Alamat itu bukan token Solana dan bukan pool Meteora DLMM.", "That address is neither a Solana token nor a Meteora DLMM pool.")
  })
})

const buildReport = Effect.fn("buildReport")(function*(address: Address) {
  const { facts, requested } = yield* resolveMint(address)
  const meteora = yield* Meteora
  const labelService = yield* Labels
  const [{ matched, pools }, labels] = yield* Effect.all(
    [meteora.poolsOf(facts.address), section(labelService.forToken(facts.address))],
    { concurrency: 2 }
  )
  const token = tokenIn(pools, facts.address)
  const tokenContext = {
    mint: facts,
    priceUsd: token?.priceUsd ?? 0,
    expectedHolders: token?.holders ?? 0,
    labels: labels.status === "ok" ? labels.data : new Map()
  }
  const main = mainPools(pools)
  const shown = requested === null || main.some((pool) => pool.address === requested.address) ? main : [...main, requested]
  const readBestPool = (best: Pool | undefined) => {
    const noPool = Effect.succeed(unavailable(words("Token ini belum punya pool Meteora DLMM.", "This token has no Meteora DLMM pool yet.")))
    return Effect.all({
      bins: best === undefined ? noPool : section(readBins(best)),
      lps: best === undefined ? noPool : section(readLiquidityProviders(best.address, tokenContext.labels))
    }, { concurrency: 2 })
  }
  // Pindaian holder paling lama, jadi bin dan LP dibaca bersamaan untuk calon pool terbaik.
  const [holders, labelHoldings, { assess, candidate, candidateSections }] = yield* Effect.all([
    section(readHolders(tokenContext)),
    labels.status === "ok" ? section(readLabelHoldings(tokenContext)) : Effect.succeed(labels),
    Effect.gen(function*() {
      const assess = yield* readAssessor(shown)
      const candidate = shown.map(assess).toSorted(compareAssessments)[0]?.pool
      return { assess, candidate, candidateSections: yield* readBestPool(candidate) }
    })
  ], { concurrency: 3 })
  const assessed = shown
    .map((pool) => assess(withHolderEvidence(pool, facts.address, holders)))
    .toSorted(compareAssessments)
  const best = assessed[0]?.pool
  const { bins, lps } = best?.address === candidate?.address ? candidateSections : yield* readBestPool(best)

  return {
    generatedAt: yield* Clock.currentTimeMillis,
    mint: facts.address,
    token,
    facts,
    mintRisks: mintRisks(facts, token ?? { symbol: "Token", isVerified: false }),
    poolCount: matched,
    pools: assessed,
    holders,
    labels: labelHoldings,
    bins,
    lps
  } satisfies TokenReport
})

const runScreen = Effect.fn("runScreen")(function*(filter: ScreenFilter) {
  const meteora = yield* Meteora
  const { matched, pools } = yield* meteora.screen(filter)
  return {
    generatedAt: yield* Clock.currentTimeMillis,
    filter,
    matched,
    scanned: pools.length,
    pools: yield* assessPools(pools)
  } satisfies ScreenResult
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

export class Binar extends Context.Service<Binar, {
  readonly screen: (filter: ScreenFilter) => Effect.Effect<ScreenResult, SourceError>
  /** Pool yang volume atau jumlah LP-nya mendadak jauh di atas biasanya. */
  readonly radar: Effect.Effect<RadarResult, SourceError>
  /** Menerima alamat mint token atau alamat pool DLMM. */
  readonly inspect: (address: Address) => Effect.Effect<TokenReport, SourceError | UserInputError>
}>()("binar/app/Binar") {
  static readonly layerWithoutSources = Layer.effect(
    Binar,
    Effect.gen(function*() {
      const sources = yield* Effect.context<Reads>()
      // Kegagalan tidak disimpan, supaya percobaan berikutnya langsung mengambil data baru.
      const onlySuccess = (ttl: Duration.Duration) => (exit: Exit.Exit<unknown, unknown>) =>
        Exit.isSuccess(exit) ? ttl : Duration.zero

      const screens = yield* Cache.makeWith(
        (key: string) => {
          const [minTvl = 0, minVolume = 0] = key.split(":").map(Number)
          return runScreen({ minTvl, minVolume }).pipe(Effect.provideContext(sources))
        },
        { capacity: 16, timeToLive: onlySuccess(SCREEN_TTL) }
      )
      const reports = yield* Cache.makeWith(
        (address: Address) => buildReport(address).pipe(Effect.provideContext(sources)),
        { capacity: 64, timeToLive: onlySuccess(REPORT_TTL) }
      )
      const screen = ({ minTvl, minVolume }: ScreenFilter) => Cache.get(screens, `${minTvl}:${minVolume}`)
      return Binar.of({
        screen,
        radar: runRadar(screen(RADAR_FILTER)).pipe(Effect.provideContext(sources)),
        inspect: (address) => Cache.get(reports, address)
      })
    })
  )

  static readonly layer = Binar.layerWithoutSources.pipe(
    Layer.provide([Meteora.layer, SolanaRpc.layer, Labels.layer])
  )
}
