import { jupiterPace, type Priority, waitForTurn } from "./jupiterPace.ts"

/** Dipakai web Jupiter sendiri dan boleh dibaca dari browser, tapi belum ada di dokumentasinya. */
const DATA_API = "https://datapi.jup.ag"

export class JupiterError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`Jupiter ${status}`)
    this.status = status
  }
}

export const getJson = async <A>(path: string, params: Readonly<Record<string, string>>, signal: AbortSignal, priority: Priority = "shown"): Promise<A> => {
  await waitForTurn(priority, signal)
  const response = await fetch(`${DATA_API}${path}?${new URLSearchParams(params)}`, { signal }).catch((error: unknown) => {
    // Di browser, blokir Jupiter datang tanpa header CORS sehingga terbaca sebagai gagal jaringan.
    if (!signal.aborted) jupiterPace.block()
    throw error
  })
  if (response.status === 429) jupiterPace.block()
  if (!response.ok) throw new JupiterError(response.status)
  return await response.json() as A
}
