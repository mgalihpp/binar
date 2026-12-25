import { type Address, getAddressEncoder, getProgramDerivedAddress } from "@solana/addresses"
import type { Bin, BinPoolState } from "../domain/OnChain.ts"
import type { Pool } from "../domain/Pool.ts"
import { binPrice } from "../domain/Risk.ts"
import { hasDiscriminator, reader, toUiAmount } from "./bytes.ts"
import { DLMM_PROGRAM } from "./programs.ts"

/** Offset mengikuti IDL lb_clmm 0.13.1. */
const LB_PAIR_DISCRIMINATOR = Uint8Array.of(33, 11, 49, 98, 181, 101, 177, 13)
const BIN_ARRAY_DISCRIMINATOR = Uint8Array.of(92, 142, 92, 220, 5, 148, 70, 181)
export const POSITION_DISCRIMINATOR = Uint8Array.of(117, 176, 212, 199, 245, 180, 133, 182)

export const BINS_PER_ARRAY = 70
const BIN_ARRAY_HEADER = 56
const BIN_SIZE = 144
const FEE_PRECISION = 1e9

/** Cukup untuk semua kolom LbPair yang dibaca `decodePoolState`. */
export const POOL_STATE_SLICE = { offset: 0, length: 152 } as const

export const decodePoolState = (address: Address, data: Uint8Array, slot: number): BinPoolState | null => {
  if (!hasDiscriminator(data, LB_PAIR_DISCRIMINATOR) || data.length < POOL_STATE_SLICE.length) return null
  const read = reader(data)
  const binStep = read.u16(80)
  const baseFeeRate = read.u16(8) * binStep * 10 * 10 ** read.u8(34)
  return {
    kind: "dlmm",
    address,
    activeBin: read.i32(76),
    binStep,
    enabled: read.u8(82) === 0,
    mintX: read.address(88),
    mintY: read.address(120),
    baseFeePct: (baseFeeRate / FEE_PRECISION) * 100,
    slot
  }
}

export const binArrayIndex = (binId: number): number => Math.floor(binId / BINS_PER_ARRAY)

export const binArrayAddress = async (pool: Address, index: number): Promise<Address> => {
  const indexSeed = new Uint8Array(8)
  new DataView(indexSeed.buffer).setBigInt64(0, BigInt(index), true)
  const [address] = await getProgramDerivedAddress({
    programAddress: DLMM_PROGRAM,
    seeds: ["bin_array", getAddressEncoder().encode(pool), indexSeed]
  })
  return address
}

export const decodeBinArray = (
  data: Uint8Array,
  index: number,
  pool: Pick<Pool, "base" | "baseIsX" | "quote" | "step">
): ReadonlyArray<Bin> => {
  if (!hasDiscriminator(data, BIN_ARRAY_DISCRIMINATOR)) return []
  const read = reader(data)
  return Array.from({ length: BINS_PER_ARRAY }, (_, i) => {
    const offset = BIN_ARRAY_HEADER + i * BIN_SIZE
    const id = index * BINS_PER_ARRAY + i
    const amounts = [read.u64(offset), read.u64(offset + 8)] as const
    const [baseRaw, quoteRaw] = pool.baseIsX ? amounts : [amounts[1], amounts[0]]
    const price = binPrice({ activeBin: id, binStep: pool.step }, pool)
    const baseAmount = toUiAmount(baseRaw, pool.base)
    const quoteAmount = toUiAmount(quoteRaw, pool.quote)
    return { id, price, baseAmount, quoteAmount, value: baseAmount * price + quoteAmount }
  })
}

/** `owner` sampai akhir `liquidity_shares` pada PositionV2. */
export const POSITION_OWNER_SLICE = { offset: 40, length: 32 + BINS_PER_ARRAY * 16 } as const

export const decodePositionOwner = (slice: Uint8Array): { owner: Address; liquidity: bigint } => {
  const read = reader(slice)
  let liquidity = 0n
  for (let i = 0; i < BINS_PER_ARRAY; i++) liquidity += read.u128(32 + i * 16)
  return { owner: read.address(0), liquidity }
}
