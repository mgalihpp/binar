import type { FindTraders } from "../../domain/Trade.ts"

export const findTraders: FindTraders = async (signatures, signal) => {
  const response = await fetch(`/api/traders?${new URLSearchParams({ signatures: signatures.join(",") })}`, { signal })
  if (!response.ok) throw new Error(String(response.status))
  return await response.json()
}
