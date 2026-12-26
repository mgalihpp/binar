/** Dipakai web Jupiter sendiri dan boleh dibaca dari browser, tapi belum ada di dokumentasinya. */
const DATA_API = "https://datapi.jup.ag"

export class JupiterError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`Jupiter ${status}`)
    this.status = status
  }
}

export const getJson = async <A>(path: string, params: Readonly<Record<string, string>>, signal: AbortSignal): Promise<A> => {
  const response = await fetch(`${DATA_API}${path}?${new URLSearchParams(params)}`, { signal })
  if (!response.ok) throw new JupiterError(response.status)
  return await response.json() as A
}
