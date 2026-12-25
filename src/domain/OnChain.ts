import type { Address } from "@solana/addresses"
import type { Words } from "./Words.ts"

interface PoolAccount {
  readonly address: Address
  readonly mintX: Address
  readonly mintY: Address
  readonly enabled: boolean
  readonly slot: number
}

/** Akun LbPair di program Meteora DLMM. */
export interface BinPoolState extends PoolAccount {
  readonly kind: "dlmm"
  readonly activeBin: number
  readonly binStep: number
  readonly baseFeePct: number
}

/** Akun Pool di program Meteora DLMM Pro. */
export interface TickPoolState extends PoolAccount {
  readonly kind: "dlmm_pro"
  /** Akar harga token Y per token X, dalam satuan terkecil kedua token. */
  readonly sqrtPrice: number
  readonly tickSpacing: number
}

export type PoolState = BinPoolState | TickPoolState

export interface Bin {
  readonly id: number
  /** Jumlah quote per satu base. */
  readonly price: number
  readonly baseAmount: number
  readonly quoteAmount: number
  /** Nilai isi bin dalam token quote. */
  readonly value: number
}

export interface BinLiquidity {
  readonly activeBin: number
  readonly bins: ReadonlyArray<Bin>
  readonly slot: number
}

export type Verification =
  | { readonly kind: "verified"; readonly slot: number; readonly priceGapPct: number }
  | { readonly kind: "mismatch"; readonly slot: number; readonly problems: ReadonlyArray<Words> }
  | { readonly kind: "unavailable"; readonly reason: Words }

/** Bagian laporan yang boleh gagal tanpa menjatuhkan seluruh laporan. */
export type Section<A> =
  | { readonly status: "ok"; readonly data: A }
  | { readonly status: "unavailable"; readonly reason: Words }
