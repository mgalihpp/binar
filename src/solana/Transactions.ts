import { type Address, isOffCurveAddress } from "@solana/addresses"
import { Schema } from "effect"
import { SolanaAddress } from "../domain/Address.ts"
import type { TradeOwners } from "../domain/Trade.ts"

const TokenBalance = Schema.Struct({
  owner: Schema.optional(SolanaAddress),
  mint: Schema.String,
  uiTokenAmount: Schema.Struct({ amount: Schema.String })
})
const TokenBalances = Schema.optional(Schema.NullOr(Schema.Array(TokenBalance)))

/** Bagian jawaban `getTransaction` (`jsonParsed`) yang dipakai untuk mencari trader. */
export const TransactionWire = Schema.Struct({
  transaction: Schema.Struct({
    message: Schema.Struct({ accountKeys: Schema.Array(Schema.Struct({ pubkey: SolanaAddress, signer: Schema.Boolean })) })
  }),
  meta: Schema.NullOr(Schema.Struct({ preTokenBalances: TokenBalances, postTokenBalances: TokenBalances }))
})

export interface TransactionOwners extends TradeOwners {
  /** Pembayar gas, yang biasanya dicatat Jupiter sebagai trader. */
  readonly payer: Address | null
}

/**
 * Siapa yang benar-benar menerima atau melepas token ini. Pembayar gas bisa saja
 * aplikasi atau perantara yang membeli lalu mengirim tokennya ke wallet lain.
 * Dipilih wallet yang memegang minimal 90% perubahannya, karena komisi dan sisa
 * pembulatan bisa mampir ke wallet lain. Bila tidak ada, dipilih dari penanda tangan.
 * Pool tidak ikut dihitung karena pemilik saldonya alamat program (off-curve).
 */
export const tradeOwners = ({ meta, transaction }: typeof TransactionWire.Type, tradedMint: string): TransactionOwners => {
  const changes = new Map<Address, bigint>()
  const add = (balances: ReadonlyArray<typeof TokenBalance.Type>, sign: bigint) => {
    for (const { mint, owner, uiTokenAmount } of balances) {
      if (mint === tradedMint && owner !== undefined) changes.set(owner, (changes.get(owner) ?? 0n) + sign * BigInt(uiTokenAmount.amount))
    }
  }
  add(meta?.preTokenBalances ?? [], -1n)
  add(meta?.postTokenBalances ?? [], 1n)
  const signers = new Set(transaction.message.accountKeys.flatMap(({ pubkey, signer }) => (signer ? [pubkey] : [])))
  const ownerOf = (direction: bigint): Address | null => {
    const movers = [...changes].flatMap(([owner, change]) => (change * direction > 0n ? [{ owner, amount: change * direction }] : []))
    const mainOf = (candidates: typeof movers) => {
      const total = candidates.reduce((sum, { amount }) => sum + amount, 0n)
      return candidates.find(({ amount }) => amount * 10n >= total * 9n)?.owner ?? null
    }
    return mainOf(movers.filter(({ owner }) => signers.has(owner) || !isOffCurveAddress(owner))) ?? mainOf(movers.filter(({ owner }) => signers.has(owner)))
  }
  return { payer: transaction.message.accountKeys[0]?.pubkey ?? null, buyer: ownerOf(1n), seller: ownerOf(-1n) }
}
