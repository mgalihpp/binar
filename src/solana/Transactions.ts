import type { Address } from "@solana/addresses"
import { Schema } from "effect"
import { SolanaAddress } from "../domain/Address.ts"

const TokenBalance = Schema.Struct({
  owner: Schema.optional(Schema.String),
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

/**
 * Penanda tangan selain pembayar gas yang saldo tokennya berubah. Null bila tidak
 * ada, atau lebih dari satu sehingga tidak bisa dipastikan siapa yang trading.
 */
export const sponsoredTrader = ({ meta, transaction }: typeof TransactionWire.Type): Address | null => {
  const changes = new Map<string, bigint>()
  const add = (balances: ReadonlyArray<typeof TokenBalance.Type>, sign: bigint) => {
    for (const { mint, owner, uiTokenAmount } of balances) {
      const key = `${owner}:${mint}`
      changes.set(key, (changes.get(key) ?? 0n) + sign * BigInt(uiTokenAmount.amount))
    }
  }
  add(meta?.preTokenBalances ?? [], -1n)
  add(meta?.postTokenBalances ?? [], 1n)
  const movers = new Set([...changes].flatMap(([key, change]) => (change === 0n ? [] : [key.split(":")[0]])))
  // Akun pertama selalu pembayar gas.
  const traders = transaction.message.accountKeys.slice(1).filter(({ pubkey, signer }) => signer && movers.has(pubkey))
  return traders.length === 1 ? traders[0]?.pubkey ?? null : null
}
