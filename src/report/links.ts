import type { Pool } from "../domain/Pool.ts"

type PoolRef = Pick<Pool, "address" | "kind">

export const poolUrl = ({ address, kind }: PoolRef): string =>
  `https://app.meteora.ag/${kind === "dlmm" ? "dlmm" : "dlmm-pro"}/${address}`
export const accountUrl = (address: string): string => `https://solscan.io/account/${address}`
export const transactionUrl = (signature: string): string => `https://solscan.io/tx/${signature}`
export const xUrl = (handle: string): string => `https://x.com/${encodeURIComponent(handle)}`

/** Solscan dan GMGN sering menolak permintaan ikon dari situs lain, jadi ikonnya diambil dari layanan favicon. */
const favicon = (domain: string): string => `https://www.google.com/s2/favicons?domain=${domain}&sz=64`

export const xLink = (handle: string) => ({ label: "X", href: xUrl(handle), icon: favicon("x.com") })

/** Ikon hanya dipakai di web. HawkFi belum mendukung DLMM Pro. */
export const poolLinks = (pool: PoolRef) => [
  { label: "Meteora", href: poolUrl(pool), icon: "https://app.meteora.ag/icons/v2.svg" },
  ...(pool.kind === "dlmm" ? [{ label: "HawkFi", href: `https://www.hawkfi.ag/meteora/${pool.address}`, icon: favicon("hawkfi.ag") }] : [])
]

export const walletLinks = (address: string) => [
  { label: "GMGN", href: `https://gmgn.ai/sol/address/${address}`, icon: favicon("gmgn.ai") },
  { label: "Solscan", href: accountUrl(address), icon: favicon("solscan.io") }
]

export const tokenLinks = (mint: string) => [
  { label: "Bubblemaps", href: `https://app.bubblemaps.io/sol/token/${mint}`, icon: favicon("bubblemaps.io") },
  { label: "Solscan", href: `https://solscan.io/token/${mint}`, icon: favicon("solscan.io") },
  { label: "Jupiter", href: `https://jup.ag/tokens/${mint}`, icon: "https://jup.ag/favicon.svg" },
  { label: "DexScreener", href: `https://dexscreener.com/solana/${mint}`, icon: "https://dexscreener.com/favicon.ico" },
  { label: "GMGN", href: `https://gmgn.ai/sol/token/${mint}`, icon: favicon("gmgn.ai") },
  { label: "RugCheck", href: `https://rugcheck.xyz/tokens/${mint}`, icon: "https://rugcheck.xyz/favicon.png" }
]
