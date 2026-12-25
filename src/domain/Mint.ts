import type { Address } from "@solana/addresses"

/** Fakta mint yang dibaca langsung dari akun Solana. */
export interface MintFacts {
  readonly address: Address
  readonly program: "spl-token" | "spl-token-2022"
  readonly decimals: number
  /** Pengali jumlah yang sedang berlaku. 1 untuk token biasa. */
  readonly uiMultiplier: number
  readonly supply: number
  readonly mintAuthority: string | null
  readonly freezeAuthority: string | null
  readonly permanentDelegate: string | null
  readonly transferFeeBps: number
  readonly transferFeeAuthority: string | null
  readonly transferHookProgram: string | null
  readonly defaultFrozen: boolean
  readonly paused: boolean
  readonly pauseAuthority: string | null
  readonly nonTransferable: boolean
  readonly slot: number
}
