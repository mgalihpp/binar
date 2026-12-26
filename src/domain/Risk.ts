import type { LpEstimate } from "./LpEstimate.ts"
import type { MintFacts } from "./Mint.ts"
import type { BinPoolState, PoolState, Verification } from "./OnChain.ts"
import { netFlowPct, type Pool, type TokenInfo } from "./Pool.ts"
import { type Words, words } from "./Words.ts"

export interface Risk {
  /** `block` berarti hindari, `hold` menahan verdict di "pantau", `warn` hanya informasi. */
  readonly severity: "block" | "hold" | "warn"
  readonly message: Words
}

const block = (message: Words): Risk => ({ severity: "block", message })
const hold = (message: Words): Risk => ({ severity: "hold", message })
const warn = (message: Words): Risk => ({ severity: "warn", message })

type Rule<A> = readonly [applies: (subject: A) => boolean, toRisk: (subject: A) => Risk]

const applyRules = <A>(rules: ReadonlyArray<Rule<A>>, subject: A): ReadonlyArray<Risk> =>
  rules.flatMap(([applies, toRisk]) => (applies(subject) ? [toRisk(subject)] : []))

interface MintSubject {
  readonly mint: MintFacts
  readonly token: Pick<TokenInfo, "isVerified" | "symbol">
}

/**
 * Penerbit resmi seperti USDC atau saham token memang memegang kewenangan ini,
 * jadi token terverifikasi cukup diberi peringatan.
 */
const about = ({ symbol }: MintSubject["token"], id: string, en: string): Words => words(`${symbol}: ${id}`, `${symbol}: ${en}`)

const blockUnlessVerified = (id: string, en: string) => ({ token }: MintSubject): Risk =>
  (token.isVerified ? warn : block)(about(token, id, en))

const MINT_RULES: ReadonlyArray<Rule<MintSubject>> = [
  [({ mint }) => mint.mintAuthority !== null, blockUnlessVerified("suplai masih bisa dicetak (mint authority aktif)", "supply can still be minted (mint authority active)")],
  [({ mint }) => mint.freezeAuthority !== null, blockUnlessVerified("saldo wallet bisa dibekukan (freeze authority aktif)", "wallet balances can be frozen (freeze authority active)")],
  [({ mint }) => mint.permanentDelegate !== null, blockUnlessVerified("ada pihak yang bisa memindahkan token siapa pun (permanent delegate)", "someone can move anyone's tokens (permanent delegate)")],
  [({ mint }) => mint.transferHookProgram !== null, blockUnlessVerified("tiap transfer menjalankan program lain (transfer hook)", "every transfer runs another program (transfer hook)")],
  [({ mint }) => mint.transferFeeBps > 0, (s) => blockUnlessVerified(`kena pajak transfer ${s.mint.transferFeeBps / 100}%`, `has a ${s.mint.transferFeeBps / 100}% transfer tax`)(s)],
  [
    ({ mint }) => mint.transferFeeBps === 0 && mint.transferFeeAuthority !== null,
    ({ token }) => warn(about(token, "pajak transfer sekarang 0% tapi bisa dinaikkan", "transfer tax is 0% now but can be raised"))
  ],
  [({ mint }) => mint.paused, ({ token }) => block(about(token, "transfer sedang dihentikan penerbit", "transfers are paused by the issuer"))],
  [
    ({ mint }) => !mint.paused && mint.pauseAuthority !== null,
    ({ token }) => warn(about(token, "transfer bisa dihentikan penerbit", "transfers can be paused by the issuer"))
  ],
  [({ mint }) => mint.nonTransferable, ({ token }) => block(about(token, "token tidak bisa ditransfer", "token cannot be transferred"))],
  [({ mint }) => mint.defaultFrozen, blockUnlessVerified("akun baru langsung beku", "new accounts start frozen")]
]

interface PoolSubject {
  readonly pool: Pool
  readonly estimate: LpEstimate | null
  readonly now: number
}

const HOUR_MS = 3_600_000
const drawdownPct = ({ day, price }: Pool): number => (day.maxPrice > 0 ? (1 - price / day.maxPrice) * 100 : 0)
const MAX_OUTFLOW_PCT = 33

const fellFromHigh = (pool: Pool): Words => {
  const drop = drawdownPct(pool).toFixed(0)
  return words(`Harga turun ${drop}% dari puncak 24 jam`, `Price is down ${drop}% from its 24h high`)
}
const ageHours = (createdAt: number, now: number): number => Math.floor((now - createdAt) / HOUR_MS)

const MAX_DEV_PCT = 15

/** Cukup untuk membuat verdict menjadi "hindari". */
export const isDevHeavy = ({ base }: Pool): boolean => !base.isVerified && base.devBalancePct >= MAX_DEV_PCT

const POOL_RULES: ReadonlyArray<Rule<PoolSubject>> = [
  [({ pool }) => pool.kind === "dlmm_pro", () => warn(words(
    "DLMM Pro masih beta tertutup, jadi hanya wallet yang masuk whitelist yang bisa buka posisi di web Meteora",
    "DLMM Pro is in private beta, so only whitelisted wallets can open a position on Meteora's site"
  ))],
  [({ pool }) => pool.isBlacklisted, () => block(words("Pool masuk daftar hitam Meteora", "Pool is blacklisted by Meteora"))],
  [({ pool }) => drawdownPct(pool) >= 80, ({ pool }) => block(fellFromHigh(pool))],
  [
    ({ pool }) => drawdownPct(pool) >= 40 && drawdownPct(pool) < 80,
    ({ pool }) => hold(fellFromHigh(pool))
  ],
  [
    ({ pool }) => !pool.base.isVerified && pool.base.topHoldersPct >= 70,
    ({ pool }) => block(words(`Holder teratas menguasai ${pool.base.topHoldersPct.toFixed(0)}% suplai`, `Top holders control ${pool.base.topHoldersPct.toFixed(0)}% of supply`))
  ],
  [
    ({ pool }) => isDevHeavy(pool),
    ({ pool }) => block(words(`Dev memegang ${pool.base.devBalancePct.toFixed(0)}% suplai`, `Dev holds ${pool.base.devBalancePct.toFixed(0)}% of supply`))
  ],
  [({ pool }) => pool.base.organicScore < 40, ({ pool }) => hold(words(
      `Aktivitas organik rendah (skor ${pool.base.organicScore.toFixed(0)})`,
      `Low organic activity (score ${pool.base.organicScore.toFixed(0)})`
    ))],
  [
    ({ now, pool }) => pool.base.createdAt > 0 && now - pool.base.createdAt < 24 * HOUR_MS,
    ({ now, pool }) => hold(words(`Token baru berumur ${ageHours(pool.base.createdAt, now)} jam`, `Token is only ${ageHours(pool.base.createdAt, now)}h old`))
  ],
  [
    ({ now, pool }) => pool.createdAt > 0 && now - pool.createdAt < 24 * HOUR_MS,
    ({ now, pool }) => hold(words(
      `Pool baru berumur ${ageHours(pool.createdAt, now)} jam, jadi datanya belum sehari penuh`,
      `Pool is only ${ageHours(pool.createdAt, now)}h old, so it has less than a day of data`
    ))
  ],
  [({ pool }) => netFlowPct(pool) <= -MAX_OUTFLOW_PCT, ({ pool }) => hold(words(
    `Penarikan bersih 24 jam menghabiskan ${(-netFlowPct(pool)).toFixed(0)}% likuiditas`,
    `Net withdrawals took out ${(-netFlowPct(pool)).toFixed(0)}% of liquidity in 24h`
  ))],
  [
    ({ estimate }) => estimate !== null && estimate.netPct < 0,
    ({ estimate }) => warn(words(
      `Fee 24 jam belum cukup menutup turunnya nilai posisi (${estimate?.netPct.toFixed(1)}%)`,
      `24h fees don't cover the drop in position value (${estimate?.netPct.toFixed(1)}%)`
    ))
  ],
  [({ pool }) => pool.totalLps > 0 && pool.totalLps < 3, ({ pool }) => hold(words(`Hanya ada ${pool.totalLps} LP`, `Only ${pool.totalLps} LP${pool.totalLps === 1 ? "" : "s"}`))]
]

const verificationRisks = (verification: Verification): ReadonlyArray<Risk> => {
  switch (verification.kind) {
    case "verified":
      return []
    case "mismatch":
      return verification.problems.map(block)
    case "unavailable":
      return [hold(words(
        `Belum bisa dicek ke Solana: ${verification.reason.id}`,
        `Couldn't check this on Solana: ${verification.reason.en}`
      ))]
  }
}

export const mintRisks = (mint: MintFacts, token: MintSubject["token"]): ReadonlyArray<Risk> =>
  applyRules(MINT_RULES, { mint, token })

export const poolRisks = (
  subject: PoolSubject & { readonly verification: Verification }
): ReadonlyArray<Risk> => [...verificationRisks(subject.verification), ...applyRules(POOL_RULES, subject)]

const MAX_PRICE_GAP_PCT = 5

/** Harga di indeks Meteora dibandingkan dengan harga di akun pool. */
export const verifyPool = (pool: Pool, state: PoolState): Verification => {
  const [mintX, mintY] = pool.baseIsX ? [pool.base, pool.quote] : [pool.quote, pool.base]
  const onChainPrice = state.kind === "dlmm" ? binPrice(state, pool) : quotePerBase(state.sqrtPrice ** 2, pool)
  const priceGapPct = pool.price > 0 ? Math.abs(onChainPrice / pool.price - 1) * 100 : Number.POSITIVE_INFINITY
  const problems = [
    ...(state.mintX === mintX.address && state.mintY === mintY.address ? [] : [words("Token di pool ini berbeda dengan data Solana", "The pool's tokens don't match Solana")]),
    ...(state.enabled ? [] : [words("Pool sudah dinonaktifkan di Solana", "The pool is disabled on Solana")]),
    ...(priceGapPct <= Math.max(MAX_PRICE_GAP_PCT, pool.step / 25)
      ? []
      : [words(
        `Harga di Solana beda ${priceGapPct.toFixed(1)}% dari data Meteora`,
        `The price on Solana is ${priceGapPct.toFixed(1)}% off from Meteora's data`
      )])
  ]
  return problems.length === 0
    ? { kind: "verified", slot: state.slot, priceGapPct }
    : { kind: "mismatch", slot: state.slot, problems }
}

type Pair = Pick<Pool, "base" | "baseIsX" | "quote">

/** `rawYPerX` adalah harga dalam satuan terkecil kedua token, seperti yang disimpan di chain. */
const quotePerBase = (rawYPerX: number, pool: Pair): number => {
  const [x, y] = pool.baseIsX ? [pool.base, pool.quote] : [pool.quote, pool.base]
  const yPerX = rawYPerX * 10 ** (x.decimals - y.decimals) * (y.uiMultiplier / x.uiMultiplier)
  return pool.baseIsX ? yPerX : 1 / yPerX
}

/** Jumlah quote per satu base pada bin aktif. */
export const binPrice = ({ activeBin, binStep }: Pick<BinPoolState, "activeBin" | "binStep">, pool: Pair): number =>
  quotePerBase((1 + binStep / 10_000) ** activeBin, pool)
