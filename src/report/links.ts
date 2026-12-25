export const poolUrl = (address: string): string => `https://app.meteora.ag/dlmm/${address}`
export const accountUrl = (address: string): string => `https://solscan.io/account/${address}`
export const xUrl = (handle: string): string => `https://x.com/${encodeURIComponent(handle)}`

/** Solscan dan GMGN sering menolak permintaan ikon dari situs lain, jadi ikonnya diambil dari layanan favicon. */
const favicon = (domain: string): string => `https://www.google.com/s2/favicons?domain=${domain}&sz=64`

/** Ikon hanya dipakai di web. */
export const poolLinks = (pool: string) => [
  { label: "Meteora", href: poolUrl(pool), icon: "https://app.meteora.ag/icons/v2.svg" },
  { label: "HawkFi", href: `https://www.hawkfi.ag/meteora/${pool}`, icon: favicon("hawkfi.ag") }
]

export const tokenLinks = (mint: string) => [
  { label: "Solscan", href: `https://solscan.io/token/${mint}`, icon: favicon("solscan.io") },
  { label: "Jupiter", href: `https://jup.ag/tokens/${mint}`, icon: "https://jup.ag/favicon.svg" },
  { label: "DexScreener", href: `https://dexscreener.com/solana/${mint}`, icon: "https://dexscreener.com/favicon.ico" },
  { label: "GMGN", href: `https://gmgn.ai/sol/token/${mint}`, icon: favicon("gmgn.ai") },
  { label: "RugCheck", href: `https://rugcheck.xyz/tokens/${mint}`, icon: "https://rugcheck.xyz/favicon.png" }
]
