const SUPPLY_TTL_MS = 45_000
const supplies = new Map<string, { readonly supply: number | null; readonly at: number }>()
const pendingSupplies = new Map<string, Promise<number | null>>()

const supplyFromSummary = (body: unknown): number | null => {
  if (typeof body !== "object" || body === null || !("token" in body)) return null
  const token = body.token
  if (typeof token !== "object" || token === null || !("marketCap" in token) || !("priceUsd" in token)) return null
  const { marketCap, priceUsd } = token
  if (typeof marketCap !== "number" || typeof priceUsd !== "number") return null
  return priceUsd > 0 && marketCap > 0 ? marketCap / priceUsd : null
}

export const cachedSupply = (mint: string): number | null | undefined => {
  const cached = supplies.get(mint)
  return cached !== undefined && Date.now() - cached.at < SUPPLY_TTL_MS ? cached.supply : undefined
}

/** Suplai dari laporan token, dipakai untuk market cap saat trade. Gagal dibaca berarti hanya harganya yang tampil. */
export const readSupply = (mint: string): Promise<number | null> => {
  const cached = cachedSupply(mint)
  if (cached !== undefined) return Promise.resolve(cached)
  const pending = pendingSupplies.get(mint)
  if (pending !== undefined) return pending
  const read = fetch(`/api/token/${encodeURIComponent(mint)}?part=summary`)
    .then(async (response) => (response.ok ? supplyFromSummary(await response.json()) : null))
    .catch(() => null)
    .then((supply) => {
      supplies.set(mint, { supply, at: Date.now() })
      pendingSupplies.delete(mint)
      return supply
    })
  pendingSupplies.set(mint, read)
  return read
}
