import { type ComponentProps, StrictMode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import type { PoolAssessment } from "../../domain/Assessment.ts"
import type { RadarResult } from "../../domain/Radar.ts"
import type { ScreenResult, TokenReport } from "../../domain/Report.ts"
import { useHold, useRemote, useRoute } from "./data.ts"
import { DetailDialog } from "./DetailDialog.tsx"
import icon from "./icon.svg"
import { WIDE } from "./motion.ts"
import { Icon, ProgressLine } from "./parts.tsx"
import { RadarPage } from "./RadarPage.tsx"
import { AlertsButton } from "./AlertsSheet.tsx"
import { SearchSheet } from "./SearchSheet.tsx"
import { saveIdentity } from "./recent.ts"
import { ScreenPage } from "./ScreenPage.tsx"
import { TokenPage } from "./TokenPage.tsx"
import { TradeAlerts } from "./TradeAlerts.tsx"
import { say } from "../../report/language.ts"
import { LanguageSwitch, useLanguage } from "./language.tsx"

const TokenRoute = ({ address, onBack, ...props }: { address: string } & Omit<ComponentProps<typeof TokenPage>, "remote" | "chosen" | "onChoose">) => {
  const hold = useHold()
  const [chosen, choose] = useState(address)
  const remote = useRemote<TokenReport>(`/api/token/${encodeURIComponent(chosen)}`, hold)
  useEffect(() => {
    if (remote.data !== null) saveIdentity(address, remote.data)
  }, [address, remote.data])
  return (
    <DetailDialog label={say("Laporan token", "Token report")} hold={hold} onClose={onBack}>
      {(close) => (
        <>
          <ProgressLine isActive={remote.isLoading || remote.isRefreshing} />
          <TokenPage remote={remote} chosen={chosen} onChoose={choose} onBack={close} {...props} />
        </>
      )}
    </DetailDialog>
  )
}

const App = () => {
  useLanguage()
  const { go, route, showTab } = useRoute()
  const listHold = useHold()
  const [listPage, setListPage] = useState<"screen" | "radar">(route.page === "radar" ? "radar" : "screen")
  const [isSearching, setIsSearching] = useState(false)
  const screen = useRemote<ScreenResult>("/api/screen", listHold)
  const radar = useRemote<RadarResult>("/api/radar", listHold)
  const list = route.page === "token" ? listPage : route.page

  // Daftar hanya bergeser masuk saat kembali dari laporan, bukan saat aplikasi pertama dibuka.
  const hasOpenedReport = useRef(false)
  if (route.page === "token") hasOpenedReport.current = true

  useEffect(() => {
    const openSearch = (event: KeyboardEvent) => {
      const isTyping = event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]") !== null
      const isSlash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping
      const isCommand = event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)
      // Panel lain yang sedang terbuka tidak ditimpa.
      if (!(isSlash || isCommand) || document.querySelector("dialog.sheet[open]") !== null) return
      event.preventDefault()
      setIsSearching(true)
    }
    addEventListener("keydown", openSearch)
    return () => removeEventListener("keydown", openSearch)
  }, [])

  const listScroll = useRef(0)
  const shownRoute = useRef(route)

  // Di layar sempit daftar dan laporan bergantian memakai scroll halaman yang sama.
  useLayoutEffect(() => {
    const shown = shownRoute.current
    shownRoute.current = route
    const isSameReport = shown.page === "token" && route.page === "token" && shown.address === route.address
    if (shown === route || isSameReport) return
    if (!matchMedia(WIDE).matches) scrollTo(0, route.page === "token" ? 0 : listScroll.current)
  }, [route])

  const open = (page: "screen" | "radar") => {
    setListPage(page)
    go({ page })
  }
  const switchTo = (page: "screen" | "radar") => {
    listScroll.current = 0
    open(page)
    scrollTo(0, 0)
  }
  /** Alamat pool atau token. Laporannya mengikuti pool yang dibuka. */
  const inspect = (address: string) => {
    if (route.page !== "token") listScroll.current = scrollY
    setListPage(list)
    go({ page: "token", address, tab: "overview" })
  }
  const select = ({ pool }: PoolAssessment) => inspect(pool.address)
  // Hanya pool yang diklik dari daftar yang boleh tampil duluan; alamat token menunggu laporannya selesai.
  const clicked = route.page === "token" ? screen.data?.pools.find(({ pool }) => pool.address === route.address) : undefined
  const known = clicked === undefined ? [] : screen.data?.pools.filter(({ pool }) => pool.base.address === clicked.pool.base.address) ?? []

  const tabs = (
    <>
      <button type="button" aria-current={list === "screen" ? "page" : undefined} onClick={() => switchTo("screen")}><Icon name="screen" />Screening</button>
      <button type="button" aria-current={list === "radar" ? "page" : undefined} onClick={() => switchTo("radar")}>
        <Icon name="radar" />Radar{radar.data === null || radar.data.hits.length === 0 ? null : <span key={radar.data.hits.length} className="count">{radar.data.hits.length}</span>}
      </button>
    </>
  )

  return (
    <div className={`app${route.page === "token" ? " has-token" : hasOpenedReport.current ? " is-back" : ""}`}>
      <header className="topbar">
        <button type="button" className="brand" onClick={() => switchTo("screen")}><img src={icon} alt="" />Binar</button>
        <nav aria-label={say("Halaman", "Pages")}>{tabs}</nav>
        <button type="button" className="search-button" onClick={() => setIsSearching(true)}><Icon name="search" /><span>{say("Cari token atau pool", "Search tokens or pools")}</span><kbd>/</kbd></button>
        <AlertsButton />
        <LanguageSwitch />
      </header>
      <main className="list-pane" {...listHold.handlers}>
        <ProgressLine isActive={(list === "radar" ? radar : screen).isRefreshing} />
        {list === "radar"
          ? <RadarPage remote={radar} onSelect={select} />
          : <ScreenPage remote={screen} selected={route.page === "token" ? route.address : null} onSelect={select} />}
      </main>
      {route.page === "token"
        ? <TokenRoute key={route.address} address={route.address} tab={route.tab} onTab={showTab} alert={route.alert} known={known} onBack={() => open(listPage)} />
        : null}
      <div className="dock">
        <nav className="tabbar" aria-label={say("Halaman", "Pages")}>{tabs}</nav>
        <button type="button" className="search-fab" aria-label={say("Cari token atau pool", "Search tokens or pools")} onClick={() => setIsSearching(true)}><Icon name="search" /></button>
      </div>
      {isSearching ? <SearchSheet pools={screen.data?.pools ?? null} onClose={() => setIsSearching(false)} onInspect={inspect} /> : null}
      <TradeAlerts />
    </div>
  )
}

const root = document.getElementById("root")
if (root !== null) createRoot(root).render(<StrictMode><App /></StrictMode>)
