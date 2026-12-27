import { type KeyboardEvent, type MouseEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import type { PoolAssessment } from "../../domain/Assessment.ts"
import type { Pool } from "../../domain/Pool.ts"
import { words } from "../../domain/Words.ts"
import { say } from "../../report/language.ts"
import { poolLinks, tokenLinks } from "../../report/links.ts"
import { pathOf, type SelectPool } from "./data.ts"
import { present } from "./motion.ts"
import { Icon, PoolIcons, PoolName, SiteIcon } from "./parts.tsx"
import { showNotice } from "./TradeAlerts.tsx"
import { useWatchToggle } from "./watchlist.ts"

/** Jarak terdekat menu ke tepi layar. */
const EDGE_PX = 8
/** Cukup lama untuk membaca "Tersalin" sebelum menunya tertutup. */
const COPIED_MS = 700

const CopyItem = ({ children, onDone, text }: { text: string; onDone: () => void; children: ReactNode }) => {
  const [result, setResult] = useState<"copied" | "failed" | null>(null)
  useEffect(() => {
    if (result !== "copied") return
    const timer = setTimeout(onDone, COPIED_MS)
    return () => clearTimeout(timer)
  }, [result])
  // Browser boleh menolak akses clipboard, misalnya karena izinnya diblokir.
  const copy = () => navigator.clipboard.writeText(text).then(() => setResult("copied"), () => setResult("failed"))
  return (
    <button type="button" role="menuitem" data-result={result ?? undefined} onClick={copy}>
      <Icon name={result === "copied" ? "check" : result === "failed" ? "close" : "copy"} />
      <span aria-live="polite">{result === "copied" ? say("Tersalin", "Copied") : result === "failed" ? say("Gagal menyalin", "Couldn't copy") : children}</span>
    </button>
  )
}

const WatchItem = ({ onDone, pool }: { pool: Pool; onDone: () => void }) => {
  const { isFull, isWatched, label, toggle } = useWatchToggle(pool)
  const save = () => {
    const wasWatched = isWatched
    toggle()
    showNotice({
      title: wasWatched ? words("Dihapus dari watchlist", "Removed from watchlist") : words("Ditambahkan ke watchlist", "Added to watchlist"),
      text: pool.name,
      token: pool.base
    })
    onDone()
  }
  return (
    <button type="button" role="menuitem" className={isWatched ? "watched" : undefined} disabled={isFull} onClick={save}><Icon name="star" />{label}</button>
  )
}

/** Panah berpindah antar pilihan, termasuk deretan ikon situs di bawah. */
const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)")]
  const current = items.findIndex((item) => item === document.activeElement)
  const target = {
    ArrowDown: current + 1,
    ArrowRight: current + 1,
    ArrowUp: current < 0 ? -1 : current - 1,
    ArrowLeft: current < 0 ? -1 : current - 1,
    Home: 0,
    End: -1
  }[event.key]
  if (target === undefined) return
  event.preventDefault()
  items.at(target % items.length)?.focus()
}

interface PoolMenuProps {
  readonly assessment: PoolAssessment
  readonly x: number
  readonly y: number
  readonly onSelect: SelectPool
  readonly onClose: () => void
}

const PoolMenu = ({ assessment, onClose, onSelect, x, y }: PoolMenuProps) => {
  const { pool } = assessment
  const layer = useRef<HTMLDialogElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (layer.current === null || menu.current === null) return
    present(layer.current)
    const { offsetHeight, offsetWidth, style } = menu.current
    style.left = `${Math.max(EDGE_PX, Math.min(x, innerWidth - offsetWidth - EDGE_PX))}px`
    style.top = `${Math.max(EDGE_PX, Math.min(y, innerHeight - offsetHeight - EDGE_PX))}px`
    menu.current.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    addEventListener("resize", onClose)
    return () => removeEventListener("resize", onClose)
  }, [])

  const close = () => {
    // Fokus hanya kembali ke barisnya kalau dialog ditutup, bukan langsung dilepas dari halaman.
    layer.current?.close()
    onClose()
  }
  const isOutside = (event: MouseEvent) => event.target === layer.current

  return (
    <dialog
      ref={layer}
      className="pool-menu"
      onClose={onClose}
      onClick={(event) => { if (isOutside(event)) close() }}
      // Klik kanan di luar menutup menu sebelum event contextmenu datang, jadi menu pool yang ditunjuk bisa langsung terbuka.
      onPointerDown={(event) => { if (event.button === 2 && isOutside(event)) close() }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div ref={menu} role="menu" tabIndex={-1} aria-label={say(`Menu ${pool.name}`, `${pool.name} menu`)} onKeyDown={moveFocus}>
        <div className="pool-menu-head"><PoolIcons pool={pool} /><PoolName pool={pool} /></div>
        <button type="button" role="menuitem" onClick={() => { close(); onSelect(assessment) }}><Icon name="screen" />{say("Buka laporan", "Open report")}</button>
        <button type="button" role="menuitem" onClick={() => { close(); onSelect(assessment, "trades") }}><Icon name="footprints" />{say("Lihat trade", "View trades")}</button>
        <a role="menuitem" href={pathOf({ page: "token", address: pool.address, tab: "overview" })} target="_blank" rel="noopener" onClick={close}><Icon name="external" />{say("Buka di tab baru", "Open in new tab")}</a>
        <hr />
        <WatchItem pool={pool} onDone={close} />
        {/* Clipboard hanya ada di HTTPS dan localhost. */}
        {navigator.clipboard === undefined ? null : (
          <>
            <CopyItem text={pool.address} onDone={close}>{say("Salin alamat pool", "Copy pool address")}</CopyItem>
            <CopyItem text={pool.base.address} onDone={close}>{say(`Salin alamat ${pool.base.symbol}`, `Copy ${pool.base.symbol} address`)}</CopyItem>
          </>
        )}
        <hr />
        <div className="pool-menu-sites" role="group" aria-label={say("Buka di situs lain", "Open on another site")}>
          {[...poolLinks(pool), ...tokenLinks(pool.base.address)].map(({ href, icon, label }) => (
            <a key={label} role="menuitem" href={href} target="_blank" rel="noreferrer noopener" aria-label={label} title={label} onClick={close}><SiteIcon name={label} src={icon} /></a>
          ))}
        </div>
      </div>
    </dialog>
  )
}

/** Menu klik kanan untuk daftar pool. `menu` dirender sekali per daftar, `openMenu` dipasang di tiap baris. */
export type OpenPoolMenu = (assessment: PoolAssessment, event: MouseEvent<HTMLElement>) => void

export const usePoolMenu = (onSelect: SelectPool) => {
  const [opened, setOpened] = useState<Pick<PoolMenuProps, "assessment" | "x" | "y"> | null>(null)
  // Stabil supaya baris yang di-memo tidak dirender ulang hanya karena handler barunya.
  const openMenu = useCallback<OpenPoolMenu>((assessment, event) => {
    event.preventDefault()
    // Dialog mengembalikan fokus ke elemen yang terakhir fokus, dan klik kanan belum tentu memindahkannya ke baris ini.
    event.currentTarget.focus({ preventScroll: true })
    setOpened({ assessment, x: event.clientX, y: event.clientY })
  }, [])
  const closeMenu = useCallback(() => setOpened(null), [])
  return { openMenu, menu: opened === null ? null : <PoolMenu {...opened} onSelect={onSelect} onClose={closeMenu} /> }
}
