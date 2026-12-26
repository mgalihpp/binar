import {
  type Address,
  getAddressEncoder,
  getProgramDerivedAddress,
  isOffCurveAddress
} from "@solana/addresses"
import { Effect } from "effect"
import { SourceError } from "../domain/Errors.ts"
import type { MintFacts } from "../domain/Mint.ts"
import {
  type HolderReport,
  type HolderWallet,
  isWhale,
  type LabelHolding,
  type LabelReport,
  type WalletLabel
} from "../domain/Wallet.ts"
import type { WalletBalance } from "../domain/WalletSize.ts"
import { reader, toUiAmount } from "../solana/bytes.ts"
import { ASSOCIATED_TOKEN_PROGRAM, INCINERATOR, SYSTEM_PROGRAM, TOKEN_PROGRAMS } from "../solana/programs.ts"
import { SolanaRpc } from "../solana/Rpc.ts"
import { resolveIdentities } from "./identity.ts"
import { words } from "../domain/Words.ts"

/** Pindaian penuh token besar mencapai ratusan MB dan menghabiskan kuota RPC. */
const MAX_FULL_SCAN_HOLDERS = 50_000
const SPL_ACCOUNT_SIZE = 165
/** Kolom `owner` lalu `amount` pada akun token. */
const OWNER_AND_AMOUNT = { offset: 32, length: 40 } as const
const AMOUNT_ONLY = { offset: 64, length: 8 } as const
const CLASSIFIED_OWNERS = 60
const SHOWN_WALLETS = 20

export interface TokenContext {
  readonly mint: MintFacts
  readonly priceUsd: number
  /** Perkiraan jumlah holder dari Meteora, hanya untuk memilih metode pindai. */
  readonly expectedHolders: number
  readonly labels: ReadonlyMap<Address, WalletLabel>
}

interface Balances {
  readonly method: HolderReport["method"]
  readonly holderCount: number | null
  readonly slot: number
  /** Terurut dari yang terbesar. */
  readonly owners: ReadonlyArray<{ readonly owner: Address; readonly amount: number }>
}

const sumByOwner = (accounts: Iterable<{ readonly owner: Address; readonly amount: bigint }>): Map<Address, bigint> => {
  const totals = new Map<Address, bigint>()
  for (const { amount, owner } of accounts) {
    if (amount > 0n) totals.set(owner, (totals.get(owner) ?? 0n) + amount)
  }
  return totals
}

const decodeHolding = (data: Uint8Array): { owner: Address; amount: bigint } => {
  const read = reader(data)
  return { owner: read.address(0), amount: read.u64(32) }
}

const rankOwners = (totals: ReadonlyMap<Address, bigint>, mint: MintFacts): Balances["owners"] =>
  [...totals]
    .sort(([, a], [, b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([owner, amount]) => ({ owner, amount: toUiAmount(amount, mint) }))

const scanAllHolders = Effect.fnUntraced(function*(mint: MintFacts) {
  const rpc = yield* SolanaRpc
  const { slot, value } = yield* rpc.scan({
    program: TOKEN_PROGRAMS[mint.program],
    slice: OWNER_AND_AMOUNT,
    filters: [
      { memcmp: { offset: 0, bytes: mint.address } },
      // Akun Token-2022 panjangnya bervariasi, jadi filter ukuran hanya untuk SPL biasa.
      ...(mint.program === "spl-token" ? [{ dataSize: SPL_ACCOUNT_SIZE }] : [])
    ]
  })
  const totals = sumByOwner(
    value.filter(({ data }) => data.length === OWNER_AND_AMOUNT.length).map(({ data }) => decodeHolding(data))
  )
  return {
    method: "full-scan",
    holderCount: totals.size,
    slot,
    owners: rankOwners(totals, mint)
  } satisfies Balances
})

const readLargestHolders = Effect.fnUntraced(function*(mint: MintFacts) {
  const rpc = yield* SolanaRpc
  const largest = yield* rpc.largestTokenAccounts(mint.address).pipe(
    Effect.mapError(({ source }) =>
      new SourceError({
        source,
        reason: "unsupported",
        words: words(
          `Token ini punya lebih dari ${MAX_FULL_SCAN_HOLDERS / 1000} ribu holder, dan RPC yang dipakai tidak menyediakan daftar holder terbesar. Isi SOLANA_RPC_URL dengan URL RPC yang memakai API key.`,
          `This token has more than ${MAX_FULL_SCAN_HOLDERS / 1000}K holders, and the current RPC doesn't list the largest ones. Set SOLANA_RPC_URL to an RPC URL that includes an API key.`
        )
      })
    )
  )
  const accounts = yield* rpc.accounts(largest.value.map(({ address }) => address), OWNER_AND_AMOUNT)
  const totals = sumByOwner(accounts.value.flatMap((account) => (account === null ? [] : [decodeHolding(account.data)])))
  return {
    method: "largest-accounts",
    holderCount: null,
    slot: accounts.slot,
    owners: rankOwners(totals, mint)
  } satisfies Balances
})

/**
 * Vault pool, escrow, dan multisig dimiliki program atau berada di luar kurva
 * ed25519. Wallet yang belum pernah menerima SOL tidak punya akun sama sekali.
 */
const isProgramControlled = (owner: Address, accountProgram: Address | null): boolean =>
  owner === INCINERATOR || isOffCurveAddress(owner) || (accountProgram !== null && accountProgram !== SYSTEM_PROGRAM)

const classifyOwners = Effect.fnUntraced(function*(owners: Balances["owners"]) {
  const rpc = yield* SolanaRpc
  const candidates = owners.slice(0, CLASSIFIED_OWNERS)
  const accounts = yield* rpc.accounts(candidates.map(({ owner }) => owner), { offset: 0, length: 0 })
  return candidates.map((candidate, i) => ({
    ...candidate,
    isProgram: isProgramControlled(candidate.owner, accounts.value[i]?.owner ?? null)
  }))
})

const supplyPctOf = (amount: number, { supply }: MintFacts): number => (supply > 0 ? (amount / supply) * 100 : 0)

export const canScanAllHolders = (expectedHolders: number): boolean => expectedHolders <= MAX_FULL_SCAN_HOLDERS

/** Porsi suplai wallet terbesar, tanpa identitas dan label yang hanya diperlukan laporan lengkap. */
export const readLargestWalletPct = Effect.fn("readLargestWalletPct")(function*(mint: MintFacts) {
  const { owners } = yield* scanAllHolders(mint)
  const largest = (yield* classifyOwners(owners)).find(({ isProgram }) => !isProgram)
  return supplyPctOf(largest?.amount ?? 0, mint)
})

export const readHolders = Effect.fn("readHolders")(function*(
  { expectedHolders, labels, mint, priceUsd }: TokenContext
) {
  const balances = yield* (canScanAllHolders(expectedHolders) ? scanAllHolders(mint) : readLargestHolders(mint))
  const classified = yield* classifyOwners(balances.owners)
  const supplyPct = (amount: number): number => supplyPctOf(amount, mint)
  const wallets = classified.filter(({ isProgram }) => !isProgram)
  const programAmount = classified.reduce((sum, { amount, isProgram }) => sum + (isProgram ? amount : 0), 0)
  const shown = wallets.slice(0, SHOWN_WALLETS)
  const identityOf = yield* resolveIdentities(shown.map(({ owner }) => owner))

  const holderWallets = shown.map(({ amount, owner }): HolderWallet => {
    const label = labels.get(owner) ?? null
    const holding = { supplyPct: supplyPct(amount), valueUsd: amount * priceUsd }
    return {
      address: owner,
      amount,
      ...holding,
      isWhale: label?.kind !== "exchange" && isWhale(holding),
      identity: identityOf(owner),
      label
    }
  })
  return {
    method: balances.method,
    holderCount: balances.holderCount,
    top10Pct: supplyPct(wallets.slice(0, 10).reduce((sum, { amount }) => sum + amount, 0)),
    programPct: supplyPct(programAmount),
    whaleCount: wallets.filter(({ amount, owner }) =>
      labels.get(owner)?.kind !== "exchange" &&
      isWhale({ supplyPct: supplyPct(amount), valueUsd: amount * priceUsd })
    ).length,
    wallets: holderWallets,
    slot: balances.slot
  } satisfies HolderReport
})

export const tokenAccountOf = async (owner: Address, mint: MintFacts): Promise<Address> => {
  const encoder = getAddressEncoder()
  const [address] = await getProgramDerivedAddress({
    programAddress: ASSOCIATED_TOKEN_PROGRAM,
    seeds: [encoder.encode(owner), encoder.encode(TOKEN_PROGRAMS[mint.program]), encoder.encode(mint.address)]
  })
  return address
}

/** Saldo SOL dan sisa token tiap wallet, terbaru dari chain. */
export const readWalletBalances = Effect.fn("readWalletBalances")(function*(mint: MintFacts, wallets: ReadonlyArray<Address>) {
  const rpc = yield* SolanaRpc
  const tokenAccounts = yield* Effect.promise(() => Promise.all(wallets.map((wallet) => tokenAccountOf(wallet, mint))))
  const [sol, tokens] = yield* Effect.all(
    [rpc.solBalances(wallets), rpc.accounts(tokenAccounts, AMOUNT_ONLY)],
    { concurrency: 2 }
  )
  return wallets.map((address, i): WalletBalance => {
    const account = tokens.value[i]
    return {
      address,
      sol: sol[i] ?? 0,
      tokenAmount: account && account.data.length === AMOUNT_ONLY.length ? toUiAmount(reader(account.data).u64(0), mint) : 0
    }
  })
})

/** Daftar holder Jupiter sering basi, jadi saldo tiap wallet berlabel dibaca ulang dari chain. */
export const readLabelHoldings = Effect.fn("readLabelHoldings")(function*(
  { labels, mint, priceUsd }: TokenContext
) {
  const rpc = yield* SolanaRpc
  const people = [...labels.values()].filter(({ kind }) => kind !== "exchange")
  const tokenAccounts = yield* Effect.promise(() =>
    Promise.all(people.map(({ address }) => tokenAccountOf(address, mint)))
  )
  const { slot, value } = yield* rpc.accounts(tokenAccounts, AMOUNT_ONLY)
  const holdings = people.flatMap((label, i): ReadonlyArray<LabelHolding> => {
    const account = value[i]
    if (!account || account.data.length < AMOUNT_ONLY.length) return []
    const amount = toUiAmount(reader(account.data).u64(0), mint)
    return amount > 0
      ? [{ label, amount, valueUsd: amount * priceUsd, supplyPct: mint.supply > 0 ? (amount / mint.supply) * 100 : 0 }]
      : []
  })
  return {
    checkedCount: people.length,
    holdings: holdings.toSorted((a, b) => b.amount - a.amount),
    slot
  } satisfies LabelReport
})
