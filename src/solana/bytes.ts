import { type Address, getAddressDecoder } from "@solana/addresses"

const addressDecoder = getAddressDecoder()

/** Pembaca little-endian dengan offset mutlak sesuai IDL. */
export const reader = (data: Uint8Array) => {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const u64 = (offset: number): bigint => view.getBigUint64(offset, true)
  return {
    u8: (offset: number): number => view.getUint8(offset),
    u16: (offset: number): number => view.getUint16(offset, true),
    i32: (offset: number): number => view.getInt32(offset, true),
    u64,
    u128: (offset: number): bigint => u64(offset) | (u64(offset + 8) << 64n),
    address: (offset: number): Address => addressDecoder.decode(data.subarray(offset, offset + 32))
  }
}

/** Jumlah seperti yang ditampilkan wallet. */
export const toUiAmount = (
  raw: bigint,
  { decimals, uiMultiplier }: { readonly decimals: number; readonly uiMultiplier: number }
): number => (Number(raw) / 10 ** decimals) * uiMultiplier

/** Membandingkan delapan byte pertama akun Anchor dengan discriminator-nya. */
export const hasDiscriminator = (data: Uint8Array, discriminator: Uint8Array): boolean =>
  data.length >= 8 && discriminator.every((byte, i) => data[i] === byte)
