import { type Address, getAddressDecoder } from "@solana/addresses"
import { Effect, Option } from "effect"
import { isSmartLp, type LpReport, type LpWallet, type WalletLabel } from "../domain/Wallet.ts"
import { Meteora } from "../meteora/Meteora.ts"
import { decodePositionOwner, POSITION_DISCRIMINATOR, POSITION_OWNER_SLICE } from "../solana/DlmmAccounts.ts"
import { DLMM_PROGRAM } from "../solana/programs.ts"
import { SolanaRpc } from "../solana/Rpc.ts"
import { resolveIdentities } from "./identity.ts"

const CHECKED_OWNERS = 30

/** Base58 dari delapan byte discriminator PositionV2, dipakai filter memcmp. */
const POSITION_FILTER = (() => {
  const padded = new Uint8Array(32)
  padded.set(POSITION_DISCRIMINATOR, 24)
  return getAddressDecoder().decode(padded).replace(/^1{24}/, "")
})()

interface OwnerPositions {
  readonly owner: Address
  readonly positions: number
  readonly liquidity: bigint
}

const groupByOwner = (positions: Iterable<{ owner: Address; liquidity: bigint }>): ReadonlyArray<OwnerPositions> => {
  const owners = new Map<Address, OwnerPositions>()
  for (const { liquidity, owner } of positions) {
    const current = owners.get(owner)
    owners.set(owner, {
      owner,
      positions: (current?.positions ?? 0) + 1,
      liquidity: (current?.liquidity ?? 0n) + liquidity
    })
  }
  return [...owners.values()].sort((a, b) => (a.liquidity < b.liquidity ? 1 : a.liquidity > b.liquidity ? -1 : 0))
}

export const readLiquidityProviders = Effect.fn("readLiquidityProviders")(function*(
  pool: Address,
  labels: ReadonlyMap<Address, WalletLabel>
) {
  const rpc = yield* SolanaRpc
  const meteora = yield* Meteora
  const { slot, value } = yield* rpc.scan({
    program: DLMM_PROGRAM,
    slice: POSITION_OWNER_SLICE,
    filters: [{ memcmp: { offset: 0, bytes: POSITION_FILTER } }, { memcmp: { offset: 8, bytes: pool } }]
  })
  const owners = groupByOwner(value.map(({ data }) => decodePositionOwner(data)))
  const candidates = owners.slice(0, CHECKED_OWNERS)

  const records = yield* Effect.forEach(
    candidates,
    ({ owner }) => Effect.option(meteora.lpRecord(owner)),
    { concurrency: 8 }
  )
  const checked = candidates.flatMap((candidate, i) => {
    const record = records[i]
    return record !== undefined && Option.isSome(record) ? [{ ...candidate, record: record.value }] : []
  })
  const identityOf = yield* resolveIdentities(checked.map(({ owner }) => owner))

  const wallets = checked.map(({ owner, positions, record }): LpWallet => ({
    address: owner,
    positions,
    record,
    isSmart: isSmartLp(record),
    identity: identityOf(owner),
    label: labels.get(owner) ?? null
  }))
  return {
    ownerCount: owners.length,
    positionCount: value.length,
    checkedCount: checked.length,
    smartCount: wallets.filter(({ isSmart }) => isSmart).length,
    wallets: wallets.toSorted((a, b) => Number(b.isSmart) - Number(a.isSmart) || b.record.pnlSol - a.record.pnlSol),
    slot
  } satisfies LpReport
})
