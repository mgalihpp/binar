/** Isi satu wallet yang dibaca dari Solana. */
export interface WalletBalance {
  readonly address: string
  readonly sol: number
  /** Jumlah token yang sedang dibuka, di akun token utama wallet itu. */
  readonly tokenAmount: number
}

export type WalletSize = "shell" | "fish" | "dolphin" | "whale"

/** Batas dalam USD dari nilai semua aset, karena wallet kaya sering hanya memegang sedikit SOL. */
export const WHALE_USD = 50_000
export const DOLPHIN_USD = 10_000
export const FISH_USD = 1_000

export const walletSize = (totalUsd: number): WalletSize =>
  totalUsd >= WHALE_USD ? "whale" : totalUsd >= DOLPHIN_USD ? "dolphin" : totalUsd >= FISH_USD ? "fish" : "shell"
