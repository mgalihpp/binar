import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react"
import type { Verdict } from "../../domain/Assessment.ts"
import type { Pool, TokenInfo } from "../../domain/Pool.ts"
import { age, compact, elapsed, percent, shortAddress, usd } from "../../report/format.ts"
import { stepName, verdictLabel, VERDICTS } from "../../report/summary.ts"
import { say } from "../../report/language.ts"
import { subscribeSeconds } from "./data.ts"

const PATHS = {
  screen: "M4 6h16M7 12h10M10 18h4",
  radar: "M12 12l6-6M12 21a9 9 0 1 1 9-9M12 16a4 4 0 1 1 4-4",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14ZM20 20l-4-4",
  copy: "M9 9h10v10H9zM5 15V5h10",
  paste: "M9 5H6v16h12V5h-3M9 3h6v4H9z",
  check: "M5 12.5l4.5 4.5L19 7.5",
  back: "M15 5l-7 7 7 7",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  down: "M6 9l6 6 6-6",
  ascending: "M12 19V5M6 11l6-6 6 6",
  descending: "M12 5v14M6 13l6 6 6-6",
  close: "M6 6l12 12M18 6L6 18",
  filter: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
  refresh: "M20 11a8 8 0 1 0-2.3 6M20 5v6h-6",
  footprints: "M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0ZM20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0ZM16 17h4M4 13h4",
  ruler: "M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.4 2.4 0 0 1 0-3.4l2.6-2.6a2.4 2.4 0 0 1 3.4 0ZM14.5 12.5l2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2",
  coin: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 18V6",
  droplet: "M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5S5 13 5 15a7 7 0 0 0 7 7Z",
  volume: "M5 20v-7M12 20V5M19 20v-11",
  banknote: "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM12 6v6l4 2",
  pie: "M21 12A9 9 0 1 1 12 3v9ZM16 3.5A9 9 0 0 1 20.5 8H16Z",
  people: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 3.2a4 4 0 0 1 0 7.6M22 21v-2a5 5 0 0 0-3.5-4.8",
  bell: "M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9ZM10 20.5a2.3 2.3 0 0 0 4 0",
  star: "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  play: "M8 5.5v13l10-6.5z",
  upload: "M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4",
  send: "M21 4L3 11.2l6.2 2.4M21 4l-3.2 15.5-8.6-5.9M21 4L9.2 13.6V20l3.3-4.1",
  external: "M10 6H6v12h12v-4M14 5h5v5M19 5l-8 8"
} as const

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
)

export const Switch = ({ children, isOn, onChange }: { children: ReactNode; isOn: boolean; onChange: (isOn: boolean) => void }) => (
  <label className="switch"><span>{children}</span><input type="checkbox" role="switch" checked={isOn} onChange={(event) => onChange(event.target.checked)} /></label>
)

/** Bila ikon gagal dimuat, dua huruf nama situsnya tampil di tempat yang sama. */
export const SiteIcon = ({ name, src }: { name: string; src: string }) => {
  const [hasFailed, setHasFailed] = useState(false)
  return hasFailed
    ? <span className="site-icon" aria-hidden="true">{name.slice(0, 2)}</span>
    : <img className="site-icon" src={src} alt="" referrerPolicy="no-referrer" onError={() => setHasFailed(true)} />
}

type TokenFace = Pick<TokenInfo, "icon" | "symbol">

const TokenIcon = ({ token }: { token: TokenFace }) => {
  const [hasFailed, setHasFailed] = useState(false)
  return hasFailed || !token.icon.startsWith("https://")
    ? <span className="token-icon token-letter">{token.symbol.slice(0, 1)}</span>
    : <img className="token-icon" src={token.icon} alt="" loading="lazy" onError={() => setHasFailed(true)} />
}

export const PoolIcons = ({ pool }: { pool: { readonly base: TokenFace; readonly quote: TokenFace } }) => (
  <span className="pool-icons"><TokenIcon key={`base ${pool.base.icon}`} token={pool.base} /><TokenIcon key={`quote ${pool.quote.icon}`} token={pool.quote} /></span>
)
export { TokenIcon }

/** DLMM biasa dibiarkan polos, jadi pool Pro langsung terlihat di daftar campuran. */
export const PoolName = ({ pool }: { pool: Pool }) => (
  <span className="pool-name"><b className="name">{pool.name}</b>{pool.kind === "dlmm_pro" ? <span className="pro-badge" title="DLMM Pro">Pro</span> : null}</span>
)

interface StatBadgeProps {
  readonly className: string
  readonly icon: keyof typeof PATHS
  readonly label: string
  readonly value: string
  /** Singkatan yang ikut tampil, untuk angka yang tidak jelas dari ikonnya saja. */
  readonly prefix?: string
}

const StatBadge = ({ className, icon, label, prefix, value }: StatBadgeProps) => (
  <span className={`stat-badge ${className}`} role="img" aria-label={`${label} ${value}`} title={`${label} ${value}`}><Icon name={icon} />{prefix === undefined ? null : `${prefix} `}{value}</span>
)

/** Jejak kaki untuk bin step, penggaris untuk tick spacing. */
export const StepBadge = ({ pool }: { pool: Pool }) => (
  <StatBadge className="step" icon={pool.kind === "dlmm" ? "footprints" : "ruler"} label={stepName(pool)} value={String(pool.step)} />
)

/** Nol di belakang koma dibuang: 2%, bukan 2.00%. */
export const FeeBadge = ({ pool }: { pool: Pool }) => (
  <StatBadge className="swap-fee" icon="coin" label="Fee" value={`${Number.parseFloat(percent(pool.baseFeePct))}%`} />
)

/** Merah kecil, kuning sedang, ungu besar, hijau sangat besar. */
const tvlSize = (tvl: number): string => tvl < 10_000 ? "small" : tvl < 100_000 ? "medium" : tvl < 1_000_000 ? "large" : "huge"

export const TvlBadge = ({ className = "", pool }: { pool: Pool; className?: string }) => (
  <StatBadge className={`pool-tvl ${tvlSize(pool.tvl)} ${className}`} icon="droplet" label="TVL" value={usd(pool.tvl)} />
)

export const VolumeBadge = ({ pool }: { pool: Pool }) => (
  <StatBadge className="pool-volume" icon="volume" label={say("Volume 24 jam", "Volume 24h")} value={usd(pool.day.volume)} />
)

export const FeesBadge = ({ pool }: { pool: Pool }) => (
  <StatBadge className="pool-fees" icon="banknote" label={say("Fee 24 jam", "Fees 24h")} value={usd(pool.day.fee)} />
)

export const AgeBadge = ({ now, pool }: { pool: Pool; now: number }) => (
  <StatBadge className="age" icon="clock" label={say("Umur pool", "Pool age")} value={age(pool.createdAt, now)} />
)

export const TokenBadges = ({ now, token }: { token: TokenInfo; now: number }) => (
  <>
    <StatBadge className="market-cap" icon="pie" label="Market cap" prefix="MC" value={usd(token.marketCap)} />
    <StatBadge className="holders" icon="people" label="Holder" value={compact(token.holders)} />
    <StatBadge className="age" icon="clock" label={say("Umur token", "Token age")} value={age(token.createdAt, now)} />
  </>
)

export const VerdictBadge = ({ verdict }: { verdict: Verdict }) => (
  <span className={`badge ${VERDICTS[verdict].tone}`}>{verdictLabel(verdict)}</span>
)

export const CopyAddress = ({ address, label }: { address: string; label: string }) => {
  const [isCopied, setIsCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async () => {
    await navigator.clipboard.writeText(address)
    setIsCopied(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setIsCopied(false), 1500)
  }
  return (
    <button type="button" className="copy" data-copied={isCopied ? "" : undefined} title={address} aria-label={`${say("Salin", "Copy")} ${label} ${address}`} onClick={copy}>
      <span aria-live="polite">{isCopied ? say("Tersalin", "Copied") : shortAddress(address)}</span>
      <Icon key={String(isCopied)} name={isCopied ? "check" : "copy"} />
    </button>
  )
}

export const toneOf = (value: number): string => (value > 0 ? "good" : value < 0 ? "bad" : "muted")

export const Facts = ({ items }: { items: ReadonlyArray<readonly [label: string, value: ReactNode, tone?: string]> }) => (
  <dl className="facts">
    {items.map(([label, value, tone]) => (
      <div key={label}><dt>{label}</dt><dd className={tone}>{value}</dd></div>
    ))}
  </dl>
)

/** Nilai yang berubah saat data diperbarui muncul halus, bukan berganti mendadak. */
export const Live = ({ children }: { children: string }) => <span key={children} className="live">{children}</span>

/**
 * Berdetak tiap detik, tapi hanya dirender ulang saat teksnya berubah:
 * React membandingkan snapshot string ini, jadi "3 jam" tidak dirender ulang tiap detik.
 */
export const Elapsed = ({ since }: { since: number }) => {
  const text = useSyncExternalStore(subscribeSeconds, () => elapsed(since, Date.now()), () => elapsed(since, Date.now()))
  return <>{text}</>
}

/** Garis tipis yang berjalan selama data diambil. Tingginya nol, jadi tidak menggeser apa pun. */
export const ProgressLine = ({ isActive }: { isActive: boolean }) => <i className="progress" data-active={isActive ? "" : undefined} aria-hidden="true" />

export const Card = ({ children, title }: { children: ReactNode; title: string }) => (
  <section className="card"><h2>{title}</h2>{children}</section>
)

interface NoticeProps {
  readonly children: ReactNode
  readonly onRetry?: () => void
  /** Mengambang di atas konten, supaya data yang sedang dibaca tidak terdorong. */
  readonly isFloating?: boolean
}

export const Notice = ({ children, isFloating = false, onRetry }: NoticeProps) => (
  <div className={`notice${isFloating ? " floating" : ""}`} role="status">
    <p>{children}</p>
    {onRetry === undefined ? null : <button type="button" className="button" onClick={onRetry}>{say("Coba lagi", "Try again")}</button>}
  </div>
)

/**
 * Teks contoh yang disembunyikan di balik shimmer. Kerangka memakai markup yang
 * sama dengan UI asli, jadi ukurannya sama dan tidak ada yang bergeser.
 */
export const Bone = ({ children }: { children: string }) => <span className="bone" aria-hidden="true">{children}</span>
