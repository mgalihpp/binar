import { useEffect, useRef, useState } from "react"
import { memoLocalized as memo } from "./language.tsx"
import { createPortal } from "react-dom"
import { makeTradeWatcher } from "../../alerts/tradeWatcher.ts"
import type { TradeAlert } from "../../domain/TradeAlert.ts"
import type { Words } from "../../domain/Words.ts"
import { usd } from "../../report/format.ts"
import { say, tell } from "../../report/language.ts"
import { sideLabel, tradeLevelText, traderName } from "../../report/trades.ts"
import { playSound } from "./alertSound.ts"
import { tradeStream } from "../../wallets/jupiterStream.ts"
import { addHistory, alertState, syncRules, useAlerts } from "./alertStore.ts"
import { LIVE_MS, repeat, visitAlert } from "./data.ts"
import { findTraders } from "./findTraders.ts"
import icon from "./icon.svg"
import { Elapsed, Icon, TokenIcon } from "./parts.tsx"
import { pushAlerts } from "./telegramPush.ts"
import { cachedSupply, readSupply } from "./tokenSupply.ts"
import { KindBadges, sideTone, WalletFace } from "./trader.tsx"

const useSupply = (mint: string): number | null => {
  const [supply, setSupply] = useState<number | null>(() => cachedSupply(mint) ?? null)
  useEffect(() => {
    let live = true
    void readSupply(mint).then((value) => { if (live) setSupply(value) })
    return () => { live = false }
  }, [mint])
  return supply
}

const CHECK_TIMEOUT_MS = 15_000
const MAX_TOASTS = 4
/** Pemberitahuan biasa hilang sendiri, tidak mengikuti lama tampil alert. */
const NOTICE_MS = 4_000
const HOST_CHECK_MS = 250

const titleOf = ({ symbol, trade }: TradeAlert): string => `${sideLabel(trade.side)} ${usd(trade.valueUsd)} ${symbol}`

const notify = async (alerts: ReadonlyArray<TradeAlert>): Promise<void> => {
  const [first] = alerts
  if (first === undefined || !alertState().look.isNotifying || document.visibilityState === "visible") return
  if (!("Notification" in window) || Notification.permission !== "granted") return
  const others = alerts.length === 1 ? "" : say(`, dan ${alerts.length - 1} trade lain`, `, and ${alerts.length - 1} more`)
  const level = tradeLevelText(first.trade, await readSupply(first.mint))
  try {
    const notification = new Notification(titleOf(first), { body: `${traderName(first.trade.trader)}${level === null ? "" : ` · ${level}`}${others}`, icon })
    notification.onclick = () => {
      window.focus()
      notification.close()
      visitAlert(first)
    }
  } catch {
    // Chrome di Android hanya menerima notifikasi dari service worker; alert di halaman tetap muncul.
  }
}

const toastListeners = new Set<(alerts: ReadonlyArray<TradeAlert>) => void>()

/** Memunculkan alert dengan suara dan tampilan pilihan pengguna. Juga dipakai tombol coba. */
export const showAlerts = (alerts: ReadonlyArray<TradeAlert>): void => {
  const [first] = alerts
  if (first === undefined) return
  const { buySound, sellSound, volume } = alertState().look
  void playSound(first.trade.side, first.trade.side === "buy" ? buySound : sellSound, volume).catch(() => {})
  void notify(alerts)
  for (const listener of toastListeners) listener(alerts)
}

/** Pemberitahuan singkat tanpa suara dan notifikasi sistem, misalnya pool yang baru disimpan ke watchlist. */
export interface ToastNotice {
  readonly title: Words
  /** Teks kedua di bawah judul, misalnya nama pool. */
  readonly text: string
  readonly token?: { readonly icon: string; readonly symbol: string }
}

const noticeListeners = new Set<(notice: ToastNotice) => void>()
let noticeCount = 0

export const showNotice = (notice: ToastNotice): void => {
  for (const listener of noticeListeners) listener(notice)
}

interface AlertShown {
  readonly kind: "alert"
  readonly alert: TradeAlert
  readonly shownAt: number
}

interface NoticeShown {
  readonly kind: "notice"
  readonly id: number
  readonly notice: ToastNotice
  readonly shownAt: number
}

type Shown = AlertShown | NoticeShown

const Toast = ({ onClose, seconds, shown: { alert, shownAt } }: { shown: AlertShown; seconds: number; onClose: () => void }) => {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (seconds === 0) return
    const timer = setTimeout(() => close.current(), shownAt + seconds * 1000 - Date.now())
    return () => clearTimeout(timer)
  }, [seconds, shownAt])
  const { icon, mint, symbol, trade } = alert
  const supply = useSupply(mint)
  const level = tradeLevelText(trade, supply)
  return (
    <li className="toast">
      <button type="button" className="toast-main" onClick={() => { onClose(); visitAlert(alert) }}>
        <span className="toast-icon">
          <TokenIcon token={{ icon, symbol }} />
          <span className={sideTone(trade.side)}><Icon name={trade.side === "buy" ? "ascending" : "descending"} /></span>
        </span>
        <span className="stack">
          <b><span className={sideTone(trade.side)}>{sideLabel(trade.side)} {usd(trade.valueUsd)}</span> {symbol}</b>
          <span className="trader"><WalletFace avatar={trade.trader.avatar ?? null} emoji={trade.trader.emoji ?? null} /><span className="wallet-name">{traderName(trade.trader)}</span><KindBadges trader={trade.trader} /></span>
          {level === null ? null : <span className="toast-level">{level}</span>}
        </span>
        <small><Elapsed since={trade.tradedAt} /></small>
      </button>
      <button type="button" className="toast-close" aria-label={say("Tutup alert", "Dismiss alert")} onClick={onClose}><Icon name="close" /></button>
    </li>
  )
}

const NoticeToast = ({ notice, onClose, shownAt }: { notice: ToastNotice; shownAt: number; onClose: () => void }) => {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const timer = setTimeout(() => close.current(), shownAt + NOTICE_MS - Date.now())
    return () => clearTimeout(timer)
  }, [shownAt])
  return (
    <li className="toast">
      <div className="toast-main">
        <span className="toast-icon">
          {notice.token === undefined ? null : <TokenIcon token={notice.token} />}
          <span><Icon name="star" /></span>
        </span>
        <span className="stack">
          <b>{tell(notice.title)}</b>
          <span className="trader">{notice.text}</span>
        </span>
      </div>
      <button type="button" className="toast-close" aria-label={say("Tutup pemberitahuan", "Dismiss notification")} onClick={onClose}><Icon name="close" /></button>
    </li>
  )
}

/**
 * Dialog modal tidak bisa diklik di belakangnya, dan drawer `show()` ada di top layer
 * sehingga toast di body tertutup. Alert ditaruh di dialog yang sedang terbuka.
 */
const topLayer = (): Element =>
  [...document.querySelectorAll("dialog:modal")].at(-1)
  ?? document.querySelector("dialog.detail-dialog[open]")
  ?? document.body

/** Memantau semua aturan selama web terbuka, di halaman mana pun. Di-memo supaya perubahan rute tidak me-render-nya ulang. */
export const TradeAlerts = memo(() => {
  const { look, rules } = useAlerts()
  const [toasts, setToasts] = useState<ReadonlyArray<Shown>>([])
  const [host, setHost] = useState<Element>(document.body)
  const hasToasts = toasts.length > 0
  const wake = useRef(() => {})

  useEffect(() => {
    const add = (alerts: ReadonlyArray<TradeAlert>) => {
      setHost(topLayer())
      setToasts((current) => [...alerts.map((alert) => ({ kind: "alert" as const, alert, shownAt: Date.now() })), ...current].slice(0, MAX_TOASTS))
    }
    toastListeners.add(add)
    return () => void toastListeners.delete(add)
  }, [])

  useEffect(() => {
    const addNotice = (notice: ToastNotice) => {
      setHost(topLayer())
      setToasts((current) => [{ kind: "notice" as const, id: ++noticeCount, notice, shownAt: Date.now() }, ...current].slice(0, MAX_TOASTS))
    }
    noticeListeners.add(addNotice)
    return () => void noticeListeners.delete(addNotice)
  }, [])

  // Dialog bisa dibuka atau ditutup selama alert masih tampil.
  useEffect(() => {
    if (!hasToasts) return
    const timer = setInterval(() => setHost(topLayer()), HOST_CHECK_MS)
    return () => clearInterval(timer)
  }, [hasToasts])

  useEffect(() => {
    const controller = new AbortController()
    const watch = makeTradeWatcher(findTraders)
    let stop = () => {}
    const check = async () => {
      const alerts = await watch(alertState().rules, AbortSignal.any([controller.signal, AbortSignal.timeout(CHECK_TIMEOUT_MS)]))
      if (controller.signal.aborted) return
      if (alerts.length > 0) {
        addHistory(alerts)
        showAlerts(alerts)
        void pushAlerts(alerts)
      }
    }
    const syncWhenVisible = () => { if (document.visibilityState === "visible") void syncRules() }
    void syncRules().then(() => {
      if (controller.signal.aborted) return
      const loop = repeat(check, LIVE_MS)
      wake.current = loop.wake
      stop = loop.stop
    })
    document.addEventListener("visibilitychange", syncWhenVisible)
    return () => {
      controller.abort()
      stop()
      document.removeEventListener("visibilitychange", syncWhenVisible)
    }
  }, [])

  const watched = JSON.stringify(rules.filter(({ isOn }) => isOn).map(({ mint, minUsd }) => [mint, minUsd]))
  useEffect(() => {
    const stops = (JSON.parse(watched) as ReadonlyArray<readonly [string, number]>).map(([mint, minUsd]) =>
      tradeStream.watch(mint, ({ usdVolume }) => { if (usdVolume >= minUsd) wake.current() }))
    return () => { for (const stopWatching of stops) stopWatching() }
  }, [watched])

  const dismiss = (shown: Shown) => setToasts((current) => current.filter((other) => other !== shown))

  return createPortal(
    <ul className="toasts" data-position={look.position} role="status">
      {toasts.map((shown) => shown.kind === "alert"
        ? <Toast key={shown.alert.trade.id} shown={shown} seconds={look.seconds} onClose={() => dismiss(shown)} />
        : <NoticeToast key={`notice-${shown.id}`} notice={shown.notice} shownAt={shown.shownAt} onClose={() => dismiss(shown)} />)}
    </ul>,
    host
  )
})
