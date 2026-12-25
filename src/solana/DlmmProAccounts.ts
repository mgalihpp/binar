import type { Address } from "@solana/addresses"
import type { TickPoolState } from "../domain/OnChain.ts"
import { hasDiscriminator, reader } from "./bytes.ts"

/** Offset mengikuti IDL dlmm_pro 0.2.0. */
const POOL_DISCRIMINATOR = Uint8Array.of(241, 154, 109, 4, 17, 177, 109, 188)
/** Bit 0 mematikan swap, bit 1 mematikan penambahan likuiditas. */
const DISABLED_MASK = 0b11
const Q64 = 2 ** 64

/** Cukup untuk semua kolom Pool yang dibaca `decodeProPoolState`. */
export const PRO_POOL_STATE_SLICE = { offset: 0, length: 568 } as const

export const decodeProPoolState = (address: Address, data: Uint8Array, slot: number): TickPoolState | null => {
  if (!hasDiscriminator(data, POOL_DISCRIMINATOR) || data.length < PRO_POOL_STATE_SLICE.length) return null
  const read = reader(data)
  return {
    kind: "dlmm_pro",
    address,
    mintX: read.address(8),
    mintY: read.address(40),
    sqrtPrice: Number(read.u128(360)) / Q64,
    tickSpacing: read.u16(564),
    enabled: (read.u16(566) & DISABLED_MASK) === 0,
    slot
  }
}
