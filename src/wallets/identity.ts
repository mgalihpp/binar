import type { Address } from "@solana/addresses"
import { Effect } from "effect"
import type { SourceError } from "../domain/Errors.ts"
import type { OnChainIdentity } from "../domain/Wallet.ts"
import {
  decodeDomainName,
  decodeFavouriteDomain,
  decodeNameOwner,
  decodeTwitterHandle,
  favouriteDomainAccount,
  NO_IDENTITY,
  reverseLookupAccount,
  twitterAccount
} from "../solana/NameService.ts"
import { SolanaRpc } from "../solana/Rpc.ts"

/**
 * Domain favorit tetap tersimpan setelah domainnya dijual, jadi domain hanya
 * dipakai bila pemiliknya sekarang masih wallet yang sama.
 */
const resolveDomains = Effect.fnUntraced(function*(favourites: ReadonlyMap<Address, Address>) {
  const rpc = yield* SolanaRpc
  const entries = [...favourites]
  const reverse = yield* Effect.promise(() => Promise.all(entries.map(([, domain]) => reverseLookupAccount(domain))))
  const { value } = yield* rpc.accounts([...entries.map(([, domain]) => domain), ...reverse])
  return new Map(entries.flatMap(([wallet], i): ReadonlyArray<readonly [Address, string]> => {
    const domain = value[i]
    const lookup = value[entries.length + i]
    if (!domain || !lookup || decodeNameOwner(domain.data) !== wallet) return []
    const name = decodeDomainName(lookup.data)
    return name === null ? [] : [[wallet, `${name}.sol`]]
  }))
})

export const resolveIdentities = Effect.fn("resolveIdentities")(function*(
  wallets: ReadonlyArray<Address>
): Effect.fn.Return<(wallet: Address) => OnChainIdentity, SourceError, SolanaRpc> {
  const rpc = yield* SolanaRpc
  const favouriteKeys = yield* Effect.promise(() => Promise.all(wallets.map(favouriteDomainAccount)))
  const twitterKeys = yield* Effect.promise(() => Promise.all(wallets.map(twitterAccount)))
  const { value } = yield* rpc.accounts([...favouriteKeys, ...twitterKeys])

  const favourites = new Map(wallets.flatMap((wallet, i): ReadonlyArray<readonly [Address, Address]> => {
    const account = value[i]
    const domain = account ? decodeFavouriteDomain(account.data) : null
    return domain === null ? [] : [[wallet, domain]]
  }))
  const domains = yield* resolveDomains(favourites)

  const identities = new Map(wallets.map((wallet, i) => {
    const twitter = value[wallets.length + i]
    return [wallet, {
      domain: domains.get(wallet) ?? null,
      twitter: twitter ? decodeTwitterHandle(twitter.data) : null
    }]
  }))
  return (wallet) => identities.get(wallet) ?? NO_IDENTITY
})
