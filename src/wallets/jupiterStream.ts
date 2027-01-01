export interface WireTrade {
  readonly actionId: string
  readonly type: string
  readonly traderAddress: string
  readonly txHash: string
  readonly usdVolume: number
  readonly amount: number
  readonly timestamp: string
  /** False bila Jupiter sendiri tidak mempercayai harga trade ini. */
  readonly isValidPrice?: boolean
  readonly walletCategories?: ReadonlyArray<string>
}

interface StreamedTrade extends WireTrade {
  readonly asset: string
  readonly isValidPosition: boolean
}

/** Dipakai web Jupiter sendiri dan bisa dibuka tanpa kunci, tapi belum ada di dokumentasinya. */
const STREAM_URL = "wss://api.jup.ag/stream/v1/ws"
/** Terukur: trade muncul di REST 1 sampai 3 detik setelah dikirim lewat WebSocket. */
const REST_LAG_MS = 4_000
const MAX_TRADES = 1_000
const FIRST_RETRY_MS = 1_000
const MAX_RETRY_MS = 30_000
/** Berpindah halaman tidak perlu memutus lalu menyambung lagi. */
const LINGER_MS = 5_000

/** "rejected" berarti trade dari REST ada yang tidak dikirim, misalnya SOL yang hanya dikirim sebagian. */
type Trust = "unverified" | "verified" | "rejected"

interface Tail {
  readonly listeners: Set<(trade: WireTrade) => void>
  readonly trades: Map<string, WireTrade>
  /** Semua trade sejak waktu ini ada di `trades`. Null selama belum tersambung. */
  coveredFrom: number | null
  trust: Trust
}

export interface LiveTrades {
  readonly txs: ReadonlyArray<WireTrade>
  /** Isinya sudah pernah dicocokkan dengan REST. */
  readonly isVerified: boolean
}

type Socket = Pick<WebSocket, "send" | "close" | "onopen" | "onmessage" | "onclose">

const parseTrades = (data: unknown): ReadonlyArray<StreamedTrade> => {
  try {
    const message = JSON.parse(String(data)) as { readonly type?: string; readonly data?: ReadonlyArray<StreamedTrade> } | null
    return message?.type === "actions" && Array.isArray(message.data) ? message.data : []
  } catch {
    return []
  }
}

/** Satu koneksi untuk semua token yang sedang dipantau. */
export const makeTradeStream = (connect: () => Socket, now: () => number = Date.now) => {
  const tails = new Map<string, Tail>()
  let socket: Socket | null = null
  let isReady = false
  /** Koneksi ini sudah pernah mengirim trade. */
  let hasHeard = false
  let retryMs = FIRST_RETRY_MS
  let retry: ReturnType<typeof setTimeout> | undefined
  let linger: ReturnType<typeof setTimeout> | undefined

  const send = (type: "subscribe:txns" | "unsubscribe:txns", assets: ReadonlyArray<string>) => socket?.send(JSON.stringify({ type, assets }))

  const subscribe = (added: ReadonlyArray<readonly [string, Tail]>) => {
    send("subscribe:txns", added.map(([mint]) => mint))
    for (const [, tail] of added) tail.coveredFrom = now()
  }

  const disconnect = () => {
    clearTimeout(retry)
    const closing = socket
    socket = null
    isReady = false
    for (const tail of tails.values()) {
      tail.trades.clear()
      tail.coveredFrom = null
      tail.trust = "unverified"
    }
    if (closing === null) return
    closing.onopen = closing.onmessage = closing.onclose = null
    closing.close()
  }

  const retryLater = () => {
    disconnect()
    if (tails.size === 0) return
    retry = setTimeout(open, retryMs)
    retryMs = Math.min(retryMs * 2, MAX_RETRY_MS)
  }

  const receive = (trade: StreamedTrade) => {
    const tail = tails.get(trade.asset)
    if (tail === undefined || tail.trust === "rejected" || !trade.isValidPosition || tail.trades.has(trade.actionId)) return
    tail.trades.set(trade.actionId, trade)
    if (tail.trades.size > MAX_TRADES) {
      // Yang terbuang belum tentu sudah dibaca, jadi pembacaan yang lebih lama dari ini kembali ke REST.
      for (const id of [...tail.trades.keys()].slice(0, MAX_TRADES / 2)) tail.trades.delete(id)
      tail.coveredFrom = now()
    }
    for (const listener of tail.listeners) listener(trade)
  }

  const open = () => {
    clearTimeout(retry)
    hasHeard = false
    try {
      socket = connect()
    } catch {
      retryLater()
      return
    }
    socket.onopen = () => {
      isReady = true
      if (tails.size > 0) subscribe([...tails])
    }
    socket.onmessage = ({ data }) => {
      const trades = parseTrades(data)
      if (trades.length === 0) return
      hasHeard = true
      retryMs = FIRST_RETRY_MS
      trades.forEach(receive)
    }
    socket.onclose = retryLater
  }

  return {
    /** Mengembalikan fungsi untuk berhenti memantau. */
    watch: (mint: string, onTrade: (trade: WireTrade) => void): () => void => {
      clearTimeout(linger)
      const tail: Tail = tails.get(mint) ?? { listeners: new Set(), trades: new Map(), coveredFrom: null, trust: "unverified" }
      tail.listeners.add(onTrade)
      if (!tails.has(mint)) {
        tails.set(mint, tail)
        if (isReady) subscribe([[mint, tail]])
        else if (socket === null && tails.size === 1) open()
      }
      return () => {
        if (!tail.listeners.delete(onTrade) || tail.listeners.size > 0) return
        tails.delete(mint)
        if (isReady) send("unsubscribe:txns", [mint])
        if (tails.size === 0) linger = setTimeout(disconnect, LINGER_MS)
      }
    },
    /** Trade yang melengkapi pembacaan REST pada `restAt` tanpa celah. Null bila hanya REST yang bisa dipercaya. */
    since: (mint: string, restAt: number): LiveTrades | null => {
      const tail = tails.get(mint)
      if (tail === undefined || tail.coveredFrom === null || tail.trust === "rejected" || restAt - REST_LAG_MS < tail.coveredFrom) return null
      return { txs: [...tail.trades.values()], isVerified: tail.trust === "verified" }
    },
    /** Mencocokkan trade baru dari REST. False bila ada yang tidak dikirim lewat WebSocket. */
    verify: (mint: string, fresh: ReadonlyArray<WireTrade>): boolean => {
      const tail = tails.get(mint)
      if (tail === undefined || fresh.length === 0) return true
      // Koneksinya putus selagi REST ditanya.
      if (tail.coveredFrom === null) return false
      if (fresh.every(({ actionId }) => tail.trades.has(actionId))) {
        tail.trust = "verified"
        return true
      }
      // Tadinya lengkap atau belum pernah mengirim apa pun, jadi yang bermasalah koneksinya, bukan tokennya.
      if (tail.trust === "verified" || !hasHeard) retryLater()
      else {
        tail.trust = "rejected"
        tail.trades.clear()
      }
      return false
    }
  }
}

export const tradeStream = makeTradeStream(() => new WebSocket(STREAM_URL))
