import type { Address } from "@solana/addresses"

/**
 * Klaim pihak lain tentang pemilik wallet. Blockchain tidak menyimpan siapa
 * yang KOL, jadi `source` selalu ikut ditampilkan.
 */
export interface WalletLabel {
  readonly address: Address
  readonly name: string
  readonly kind: "kol" | "top-trader" | "exchange"
  readonly twitter: string | null
  /** Foto profil X. Kosong bila tidak ada, lalu UI memakai emoji. */
  readonly avatar: string | null
  /** Emoji dari catatan sendiri. Dipakai bila foto profil tidak ada. */
  readonly emoji: string | null
  readonly source: string
}

/** Nama di laporan teks: emoji hanya bila tidak ada foto profil. */
export const labelledName = ({ avatar, emoji, name }: Pick<WalletLabel, "avatar" | "emoji" | "name">): string =>
  avatar !== null || emoji === null ? name : `${emoji} ${name}`

/** Identitas yang dibuktikan di chain: domain .sol yang masih dimiliki dan handle X yang terverifikasi SNS. */
export interface OnChainIdentity {
  readonly domain: string | null
  readonly twitter: string | null
}

export interface HolderWallet {
  readonly address: Address
  readonly amount: number
  readonly supplyPct: number
  readonly valueUsd: number
  readonly isWhale: boolean
  readonly identity: OnChainIdentity
  readonly label: WalletLabel | null
}

export interface HolderReport {
  readonly method: "full-scan" | "largest-accounts"
  /** Null bila metode yang dipakai tidak bisa menghitung seluruh holder. */
  readonly holderCount: number | null
  readonly top10Pct: number
  readonly programPct: number
  readonly whaleCount: number
  readonly wallets: ReadonlyArray<HolderWallet>
  readonly slot: number
}

/** Rekam jejak LP satu wallet di seluruh pool DLMM. */
export interface LpRecord {
  readonly closedPositions: number
  readonly pnlSol: number
  readonly pnlSolPct: number
  readonly pnlUsd: number
}

export interface LpWallet {
  readonly address: Address
  readonly positions: number
  readonly record: LpRecord
  readonly isSmart: boolean
  readonly identity: OnChainIdentity
  readonly label: WalletLabel | null
}

export interface LpReport {
  readonly ownerCount: number
  readonly positionCount: number
  readonly checkedCount: number
  readonly smartCount: number
  readonly wallets: ReadonlyArray<LpWallet>
  readonly slot: number
}

/** Wallet berlabel KOL atau top trader yang saldonya sudah dipastikan ada di chain. */
export interface LabelHolding {
  readonly label: WalletLabel
  readonly amount: number
  readonly valueUsd: number
  readonly supplyPct: number
}

export interface LabelReport {
  /** Jumlah wallet berlabel yang saldonya dicek, termasuk yang ternyata sudah tidak memegang. */
  readonly checkedCount: number
  readonly holdings: ReadonlyArray<LabelHolding>
  readonly slot: number
}

const WHALE_SUPPLY_PCT = 1
const WHALE_VALUE_USD = 100_000

export const isWhale = (holding: { readonly supplyPct: number; readonly valueUsd: number }): boolean =>
  holding.supplyPct >= WHALE_SUPPLY_PCT || holding.valueUsd >= WHALE_VALUE_USD

const SMART_MIN_CLOSED_POSITIONS = 30
const SMART_MIN_PNL_SOL = 5

/** PnL dihitung dalam SOL supaya naik-turun harga SOL tidak ikut terbaca sebagai keahlian. */
export const isSmartLp = (record: LpRecord): boolean =>
  record.closedPositions >= SMART_MIN_CLOSED_POSITIONS && record.pnlSol >= SMART_MIN_PNL_SOL && record.pnlSolPct > 0
