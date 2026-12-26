import { type PointerEvent, useCallback, useEffect, useState } from "react"
import type { Candle } from "../../domain/Chart.ts"
import type { Pool, Timeframe } from "../../domain/Pool.ts"
import { type Words, words } from "../../domain/Words.ts"
import { cycleSort, type Direction, flipSort, parseSorting, type Sorting, toggleSort } from "./poolSort.ts"
import { DATA_API, ohlcvParams, toCandles } from "../../meteora/ohlcv.ts"

const REFRESH_MS = 60_000

/** Selama kursor berada di atas data, pembaruan otomatis ditunda supaya isinya tidak berganti saat dibaca. */
export interface Hold {
  readonly isHeld: () => boolean
  readonly onRelease: (listener: () => void) => () => void
  readonly handlers: {
    readonly onPointerEnter: (event: PointerEvent) => void
    readonly onPointerLeave: () => void
  }
}

const makeHold = (): Hold => {
  const listeners = new Set<() => void>()
  let isHeld = false
  return {
    isHeld: () => isHeld,
    onRelease: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    handlers: {
      // Sentuhan bukan hover: jari yang sudah diangkat tidak sedang membaca apa pun.
      onPointerEnter: ({ pointerType }) => {
        isHeld = pointerType === "mouse"
      },
      onPointerLeave: () => {
        isHeld = false
        for (const listener of listeners) listener()
      }
    }
  }
}
export const useHold = (): Hold => useState(makeHold)[0]

export interface Remote<A> {
  readonly data: A | null
  readonly error: Words | null
  readonly isLoading: boolean
  /** Pembaruan otomatis sedang mengambil data, sementara data lama masih tampil. */
  readonly isRefreshing: boolean
  readonly reload: () => void
}

interface RemoteState<A> {
  readonly url: string
  readonly data: A | null
  readonly error: Words | null
}

/** Kursor yang tertinggal di atas data tidak menahan apa pun selama tab tidak terlihat. */
const isBeingRead = (hold: Hold): boolean => hold.isHeld() && document.visibilityState === "visible"

/** Tetap diperbarui saat tab berada di belakang. Data lama tetap ditampilkan saat pembaruan gagal, bersama pesan errornya. */
export const useRemote = <A>(url: string, hold: Hold): Remote<A> => {
  const [state, setState] = useState<RemoteState<A>>({ url, data: null, error: null })
  const [attempt, setAttempt] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const reload = useCallback(() => setAttempt((current) => current + 1), [])

  useEffect(() => {
    const controller = new AbortController()
    let isDue = false

    const read = async (): Promise<(current: RemoteState<A>) => RemoteState<A>> => {
      const fail = (error: Words) => (current: RemoteState<A>) => ({ url, data: current.url === url ? current.data : null, error })
      try {
        const response = await fetch(url, { signal: controller.signal })
        const body = await response.json()
        if (response.ok) return () => ({ url, data: body as A, error: null })
        // Hanya kesalahan input yang pesannya ditujukan untuk pengguna; sisanya rincian teknis.
        return fail(response.status === 400 ? body.words : words("Data gagal dimuat.", "Couldn't load the data."))
      } catch {
        return fail(words("Koneksi terputus.", "Connection lost."))
      }
    }
    const load = async () => {
      setIsLoading(true)
      setIsRefreshing(false)
      const update = await read()
      if (controller.signal.aborted) return
      setState(update)
      setIsLoading(false)
    }
    const refreshIfDue = async () => {
      if (!isDue || isBeingRead(hold)) return
      isDue = false
      setIsRefreshing(true)
      const update = await read()
      if (controller.signal.aborted) return
      setIsRefreshing(false)
      // Kursor bisa masuk selagi data diambil; hasilnya dibuang dan diambil lagi setelah kursor pergi.
      if (isBeingRead(hold)) isDue = true
      else setState(update)
    }

    void load()
    const timer = setInterval(() => {
      isDue = true
      void refreshIfDue()
    }, REFRESH_MS)
    const stopListening = hold.onRelease(refreshIfDue)
    document.addEventListener("visibilitychange", refreshIfDue)
    return () => {
      controller.abort()
      clearInterval(timer)
      stopListening()
      document.removeEventListener("visibilitychange", refreshIfDue)
    }
  }, [url, attempt, hold])

  const isCurrent = state.url === url
  return { data: isCurrent ? state.data : null, error: isCurrent ? state.error : null, isLoading, isRefreshing, reload }
}

const LIVE_MS = 5_000
/** Cukup untuk menyambung riwayat dari server, yang bisa tertinggal beberapa menit. */
const LIVE_CANDLES = 3

interface LiveCandles {
  readonly candles: ReadonlyArray<Candle>
  /** False bila pengambilan terakhir gagal; candle sebelumnya tetap dipakai supaya harga tidak mundur. */
  readonly isLive: boolean
}
const NOT_LIVE: LiveCandles = { candles: [], isLive: false }

/** Candle terbaru, langsung dari Meteora supaya tidak tertahan cache server. */
export const useLiveCandles = ({ address, kind }: Pick<Pool, "address" | "kind">, timeframe: Timeframe): LiveCandles => {
  const key = `${address}:${timeframe}`
  const [live, setLive] = useState({ ...NOT_LIVE, key })
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      try {
        const params = new URLSearchParams(ohlcvParams(timeframe, Date.now(), LIVE_CANDLES))
        const response = await fetch(`${DATA_API[kind]}/pools/${address}/ohlcv?${params}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(LIVE_MS)]) })
        if (!response.ok) throw new Error(String(response.status))
        const candles = toCandles((await response.json()).data)
        if (!controller.signal.aborted) setLive({ key, candles, isLive: true })
      } catch {
        if (!controller.signal.aborted) setLive((current) => ({ ...current, isLive: false }))
      }
      if (!controller.signal.aborted) timer = setTimeout(read, LIVE_MS)
    }
    void read()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [key, address, kind, timeframe])
  return live.key === key ? live : NOT_LIVE
}

export type Route = { readonly page: "screen" } | { readonly page: "radar" } | { readonly page: "token"; readonly address: string }

const readRoute = (): Route => {
  const [, first, second] = location.pathname.split("/")
  if (first === "token" && second !== undefined && second !== "") return { page: "token", address: decodeURIComponent(second) }
  return first === "radar" ? { page: "radar" } : { page: "screen" }
}

export const pathOf = (route: Route): string =>
  route.page === "token" ? `/token/${encodeURIComponent(route.address)}` : route.page === "radar" ? "/radar" : "/"

export const useRoute = (): readonly [Route, (route: Route) => void] => {
  const [route, setRoute] = useState(readRoute)
  useEffect(() => {
    const sync = () => setRoute(readRoute())
    addEventListener("popstate", sync)
    return () => removeEventListener("popstate", sync)
  }, [])
  const go = useCallback((next: Route) => {
    history.pushState(null, "", pathOf(next))
    setRoute(next)
  }, [])
  return [route, go]
}

/** Pilihan yang tetap sama setelah halaman dimuat ulang. Nilai tersimpan yang sudah tidak dikenal diabaikan. */
export const useSavedChoice = <K extends string>(name: string, options: ReadonlyArray<K>, initial: K): readonly [K, (choice: K) => void] => {
  const key = `binar.${name}`
  const [choice, setChoice] = useState(() => options.find((option) => option === localStorage.getItem(key)) ?? initial)
  return [choice, (next) => {
    setChoice(next)
    localStorage.setItem(key, next)
  }]
}

interface SavedSorting<K extends string> {
  readonly sorting: Sorting<K>
  readonly toggle: (key: K) => void
  readonly flip: (key: K) => void
  readonly cycle: (key: K) => void
  readonly reset: () => void
}

export const useSavedSorting = <K extends string>(name: string, sorts: Readonly<Record<K, { readonly first: Direction }>>): SavedSorting<K> => {
  const key = `binar.${name}`
  const [sorting, setSorting] = useState(() => parseSorting(localStorage.getItem(key), Object.keys(sorts) as Array<K>))
  const save = (next: Sorting<K>) => {
    setSorting(next)
    localStorage.setItem(key, JSON.stringify(next))
  }
  return {
    sorting,
    toggle: (chosen) => save(toggleSort(sorting, chosen, sorts[chosen].first)),
    flip: (chosen) => save(flipSort(sorting, chosen)),
    cycle: (chosen) => save(cycleSort(sorting, chosen, sorts[chosen].first)),
    reset: () => save({} as Sorting<K>)
  }
}
