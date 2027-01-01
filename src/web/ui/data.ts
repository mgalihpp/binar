import { type PointerEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { PoolAssessment } from "../../domain/Assessment.ts"
import { acceptsLivePrice, applyLivePrice, type Candle, joinCandles, keepsLiveTick, repairCandles, yPerXFromUsd } from "../../domain/Chart.ts"
import type { Pool, Timeframe } from "../../domain/Pool.ts"
import type { TradeAlert } from "../../domain/TradeAlert.ts"
import { type Words, words } from "../../domain/Words.ts"
import { cycleSort, type Direction, flipSort, parseSorting, type Sorting, toggleSort } from "./poolSort.ts"
import { jupiterMinuteParams, readJupiterChart, toMinuteCandles } from "../../jupiter/ohlcv.ts"
import { DATA_API, ohlcvParams, toCandles } from "../../meteora/ohlcv.ts"
import { getJson } from "../../wallets/jupiterApi.ts"
import { tradeStream } from "../../wallets/jupiterStream.ts"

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
  readonly url: string | null
  readonly data: A | null
  readonly error: Words | null
}

/** Kursor yang tertinggal di atas data tidak menahan apa pun selama tab tidak terlihat. */
const isBeingRead = (hold: Hold): boolean => hold.isHeld() && document.visibilityState === "visible"

/** Tetap diperbarui saat tab berada di belakang. Data lama tetap ditampilkan saat pembaruan gagal, bersama pesan errornya. URL null menghentikannya. */
export const useRemote = <A>(url: string | null, hold: Hold): Remote<A> => {
  const [state, setState] = useState<RemoteState<A>>({ url, data: null, error: null })
  const [attempt, setAttempt] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const reload = useCallback(() => setAttempt((current) => current + 1), [])

  useEffect(() => {
    if (url === null) {
      setIsLoading(false)
      setIsRefreshing(false)
      return
    }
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

  const data = state.url === url ? state.data : null
  const error = state.url === url ? state.error : null
  // Identitas objek stabil selama isinya sama, supaya komponen induk yang di-memo tidak ikut dirender ulang.
  return useMemo<Remote<A>>(() => ({ data, error, isLoading, isRefreshing, reload }), [data, error, isLoading, isRefreshing, reload])
}

export const LIVE_MS = 5_000
const READ_TIMEOUT_MS = 8_000
/** Cukup untuk menyambung riwayat dari server, yang bisa tertinggal beberapa menit. */
const LIVE_CANDLES = 3

interface LiveCandles {
  readonly candles: ReadonlyArray<Candle>
  /** False bila pengambilan terakhir gagal; candle sebelumnya tetap dipakai supaya harga tidak mundur. */
  readonly isLive: boolean
}
const NO_CANDLES: ReadonlyArray<Candle> = []

interface Poll<A> {
  readonly data: A | null
  readonly isLive: boolean
  readonly hasFailed: boolean
}
const NOT_POLLED: Poll<never> = { data: null, isLive: false, hasFailed: false }

/** Token yang ramai bisa punya belasan trade per detik, dan tiap pembacaan memeriksa pemilik trade di server. */
const MIN_GAP_MS = 2_000

/** Mengulang `run` dengan jeda `everyMs`. `wake` memajukan giliran berikutnya. */
export const repeat = (run: () => Promise<void>, everyMs: number): { readonly wake: () => void; readonly stop: () => void } => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let startedAt = 0
  let isRunning = false
  let isWoken = false
  let isStopped = false
  const next = async () => {
    clearTimeout(timer)
    startedAt = Date.now()
    isRunning = true
    isWoken = false
    await run()
    isRunning = false
    if (isStopped) return
    if (isWoken) wake()
    else timer = setTimeout(next, everyMs)
  }
  const wake = () => {
    if (isStopped) return
    if (isRunning) {
      isWoken = true
      return
    }
    clearTimeout(timer)
    const waitMs = startedAt + MIN_GAP_MS - Date.now()
    // Tanpa timer bila sudah boleh, karena browser menahan timer di tab yang tidak dilihat.
    if (waitMs <= 0) void next()
    else timer = setTimeout(next, waitMs)
  }
  void next()
  return {
    wake,
    stop: () => {
      isStopped = true
      clearTimeout(timer)
    }
  }
}

/**
 * Membaca ulang terus selama komponennya tampil. `key` harus memuat semua yang dipakai `read`;
 * null menghentikannya. Data terakhir tetap dipakai saat satu pembacaan gagal.
 * `listen` mendaftarkan kabar yang membuat pembacaan berikutnya langsung dijalankan.
 */
export const usePoll = <A>(key: string | null, everyMs: number, read: (signal: AbortSignal) => Promise<A>, listen?: (wake: () => void) => () => void): Poll<A> => {
  const [poll, setPoll] = useState<Poll<A> & { readonly key: string | null }>({ ...NOT_POLLED, key })
  useEffect(() => {
    if (key === null) return
    const controller = new AbortController()
    const loop = repeat(async () => {
      try {
        const data = await read(AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)]))
        if (!controller.signal.aborted) setPoll({ key, data, isLive: true, hasFailed: false })
      } catch {
        if (!controller.signal.aborted) setPoll((current) => ({ key, data: current.key === key ? current.data : null, isLive: false, hasFailed: true }))
      }
    }, everyMs)
    const stopListening = listen?.(loop.wake)
    return () => {
      controller.abort()
      loop.stop()
      stopListening?.()
    }
  }, [key, everyMs])
  return poll.key === key ? poll : NOT_POLLED
}

/** Candle terbaru, langsung dari sumbernya supaya tidak tertahan cache server. */
export const useLiveCandles = (pool: Pool, timeframe: Timeframe, history: ReadonlyArray<Candle>): LiveCandles => {
  const { address, kind } = pool
  const tokenX = pool.baseIsX ? pool.base.address : pool.quote.address
  const tokenY = pool.baseIsX ? pool.quote.address : pool.base.address
  const { data, isLive } = usePoll(`${kind}:${address}:${timeframe}`, LIVE_MS, async (signal) => {
    if (timeframe === "1m") {
      const params = jupiterMinuteParams(LIVE_CANDLES, Date.now())
      const [base, quote] = await Promise.all([
        getJson<unknown>(`/v2/charts/${tokenX}`, params, signal),
        getJson<unknown>(`/v2/charts/${tokenY}`, params, signal)
      ])
      const tokenXChart = readJupiterChart(base)
      const tokenYChart = readJupiterChart(quote)
      if (tokenXChart === null || tokenYChart === null) throw new Error("jupiter")
      return toMinuteCandles(tokenXChart, tokenYChart)
    }
    const params = new URLSearchParams(ohlcvParams(timeframe, Date.now(), LIVE_CANDLES))
    const response = await fetch(`${DATA_API[kind]}/pools/${address}/ohlcv?${params}`, { signal })
    if (!response.ok) throw new Error(String(response.status))
    return repairCandles(toCandles((await response.json()).data))
  })
  const [ticks, setTicks] = useState<ReadonlyArray<Candle>>(NO_CANDLES)
  const [streamed, setStreamed] = useState(false)
  const polled = data ?? NO_CANDLES
  const polledRef = useRef(polled)
  const historyRef = useRef(history)
  polledRef.current = polled
  historyRef.current = history
  useEffect(() => {
    setTicks((current) => {
      const tick = current.at(-1)
      const last = (data ?? NO_CANDLES).at(-1)
      if (tick === undefined || last === undefined) return NO_CANDLES
      // Poll yang masih tertinggal tidak boleh menghapus harga live yang sudah lebih jauh.
      // Wick yang meleset jauh dari candle sekitarnya dibuang, karena poll tidak akan pernah mengakuinya.
      if (!keepsLiveTick(tick, last, joinCandles([historyRef.current, data ?? NO_CANDLES]))) return NO_CANDLES
      // Volume REST yang lebih baru menutup trade yang terlewat dari WebSocket.
      if (tick.openedAt !== last.openedAt || last.volumeUsd <= tick.volumeUsd) return current
      return [{ ...tick, volumeUsd: last.volumeUsd }]
    })
  }, [data])
  useEffect(() => {
    setTicks(NO_CANDLES)
    setStreamed(false)
    return tradeStream.watch(pool.base.address, (trade) => {
      if (trade.type !== "buy" && trade.type !== "sell") return
      // Harga yang Jupiter tandai tidak sah bisa meleset jauh, lalu wick-nya menahan sumbu sampai menit berganti.
      if (trade.isValidPrice === false) return
      const price = yPerXFromUsd(trade.amount > 0 ? trade.usdVolume / trade.amount : 0, pool.quote.priceUsd, pool.baseIsX)
      if (price === null) return
      if (!acceptsLivePrice(joinCandles([historyRef.current, polledRef.current]), price)) return
      const at = Date.parse(trade.timestamp)
      if (!Number.isFinite(at)) return
      setStreamed(true)
      setTicks((current) => {
        const base = joinCandles([historyRef.current, polledRef.current, current])
        const next = applyLivePrice(base, timeframe, at, price, trade.usdVolume)
        const last = next.at(-1)
        return next === base || last === undefined ? current : [last]
      })
    })
  }, [pool.base.address, pool.baseIsX, pool.quote.priceUsd, timeframe])
  return { candles: joinCandles([polled, ticks]), isLive: isLive || streamed }
}

const ticks = new Set<() => void>()
let ticking: ReturnType<typeof setInterval> | undefined

/** Detik saat ini. Satu timer dipakai bersama semua yang menampilkannya. */
const getSecond = (): number => Math.floor(Date.now() / 1_000)
export const subscribeSeconds = (listener: () => void): (() => void) => {
  ticks.add(listener)
  ticking ??= setInterval(() => { for (const tick of ticks) tick() }, 1_000)
  return () => {
    ticks.delete(listener)
    if (ticks.size > 0) return
    clearInterval(ticking)
    ticking = undefined
  }
}
export const useSecond = (): number => useSyncExternalStore(subscribeSeconds, getSecond, getSecond)

export const TOKEN_TABS = ["overview", "trades", "holders", "lps"] as const
export type TokenTab = typeof TOKEN_TABS[number]

/** Membuka laporan pool dari daftar. Tanpa `tab`, yang terbuka ringkasannya. */
export type SelectPool = (assessment: PoolAssessment, tab?: TokenTab) => void

const LIST_PAGES = ["screen", "radar", "watchlist"] as const
export type ListPage = typeof LIST_PAGES[number]

export type Route =
  | { readonly page: ListPage }
  | { readonly page: "not_found"; readonly path: string }
  /** `alert` hanya ada bila laporannya dibuka dari alert. Tidak ikut di URL, jadi hilang saat halaman dimuat ulang. */
  | { readonly page: "token"; readonly address: string; readonly tab: TokenTab; readonly alert?: TradeAlert }

const visits = new Set<(route: Route) => void>()

/** Untuk komponen yang tidak menerima `go`. */
const visit = (route: Route): void => {
  for (const go of visits) go(route)
}
export const visitToken = (address: string): void => visit({ page: "token", address, tab: "overview" })
/** Membuka laporan token di tab Trade beserta wallet yang memicu alert. */
export const visitAlert = (alert: TradeAlert): void => visit({ page: "token", address: alert.mint, tab: "trades", alert })

const decodeSegment = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const readRoute = (): Route => {
  const segments = location.pathname.split("/").filter(Boolean)
  if (segments.length === 0) return { page: "screen" }
  const [first, second] = segments
  if (first === "token" && segments.length === 2 && second !== undefined) {
    return { page: "token", address: decodeSegment(second), tab: TOKEN_TABS.find((tab) => `#${tab}` === location.hash) ?? "overview" }
  }
  const page = segments.length === 1 ? LIST_PAGES.find((item) => item === first) : undefined
  if (page !== undefined) return { page }
  return { page: "not_found", path: location.pathname }
}

export const pathOf = (route: Route): string =>
  route.page === "token"
    ? `/token/${encodeURIComponent(route.address)}${route.tab === "overview" ? "" : `#${route.tab}`}`
    : route.page === "not_found"
      ? route.path
      : route.page === "screen" ? "/" : `/${route.page}`

interface Navigation {
  readonly route: Route
  readonly go: (route: Route) => void
  /** Pindah tab tidak menambah riwayat, jadi tombol kembali tetap menutup laporan. */
  readonly showTab: (tab: TokenTab) => void
}

export const useRoute = (): Navigation => {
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
  useEffect(() => {
    visits.add(go)
    return () => void visits.delete(go)
  }, [go])
  const showTab = useCallback((tab: TokenTab) => {
    if (route.page !== "token") return
    const next = { ...route, tab }
    history.replaceState(null, "", pathOf(next))
    setRoute(next)
  }, [route])
  return { route, go, showTab }
}

/** Pilihan yang tetap sama setelah halaman dimuat ulang. Nilai tersimpan yang sudah tidak dikenal diabaikan. */
export const useSavedChoice = <K extends string>(name: string, options: ReadonlyArray<K>, initial: K): readonly [K, (choice: K) => void] => {
  const key = `tideonix.${name}`
  const [choice, setChoice] = useState(() => options.find((option) => option === localStorage.getItem(key)) ?? initial)
  const choose = useCallback((next: K) => {
    setChoice(next)
    localStorage.setItem(key, next)
  }, [key])
  return [choice, choose]
}

interface SavedSorting<K extends string> {
  readonly sorting: Sorting<K>
  readonly toggle: (key: K) => void
  readonly flip: (key: K) => void
  readonly cycle: (key: K) => void
  readonly reset: () => void
}

export const useSavedSorting = <K extends string>(name: string, sorts: Readonly<Record<K, { readonly first: Direction }>>): SavedSorting<K> => {
  const key = `tideonix.${name}`
  const [sorting, setSorting] = useState(() => parseSorting(localStorage.getItem(key), Object.keys(sorts) as Array<K>))
  const save = useCallback((next: Sorting<K>) => {
    setSorting(next)
    localStorage.setItem(key, JSON.stringify(next))
  }, [key])
  const toggle = useCallback((chosen: K) => save(toggleSort(sorting, chosen, sorts[chosen].first)), [save, sorting, sorts])
  const flip = useCallback((chosen: K) => save(flipSort(sorting, chosen)), [save, sorting])
  const cycle = useCallback((chosen: K) => save(cycleSort(sorting, chosen, sorts[chosen].first)), [save, sorting, sorts])
  const reset = useCallback(() => save({} as Sorting<K>), [save])
  return { sorting, toggle, flip, cycle, reset }
}
