import { type ComponentProps, StrictMode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import type { RadarResult } from "../../domain/Radar.ts"
import type { PoolsResult, ScreenResult, TokenReport } from "../../domain/Report.ts"
import { type ListPage, type SelectPool, type TokenTab, useHold, useRemote, useRoute } from "./data.ts"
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
import { useWatchlist } from "./watchlist.ts"
import { WatchlistPage } from "./WatchlistPage.tsx"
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
  const [listPage, setListPage] = useState<ListPage>(route.page === "token" ? "screen" : route.page)
  const [isSearching, setIsSearching] = useState(false)
  const screen = useRemote<ScreenResult>("/api/screen", listHold)
  const radar = useRemote<RadarResult>("/api/radar", listHold)
  const list = route.page === "token" ? listPage : route.page
  const watchlist = useWatchlist()
  const watched = useRemote<PoolsResult>(
    list === "watchlist" && watchlist.length > 0 ? `/api/pools?addresses=${watchlist.map(({ address }) => address).join()}` : null,
    listHold
  )
  const remotes = { screen, radar, watchlist: watched }

  // Daftar hanya bergeser masuk saat kembali dari laporan, bukan saat aplikasi pertama dibuka.
  const hasOpenedReport = useRef(false)
  if (route.page === "token") hasOpenedReport.current = true

  useEffect(() => {
    const openSearch = (event: KeyboardEvent) => {
      const isTyping = event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]") !== null
      const isSlash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping
      const isCommand = event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)
      // Panel lain yang sedang terbuka tidak ditimpa.
      if (!(isSlash || isCommand) || document.querySelector("dialog:is(.sheet, .pool-menu)[open]") !== null) return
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

  const open = (page: ListPage) => {
    setListPage(page)
    go({ page })
  }
  const switchTo = (page: ListPage) => {
    listScroll.current = 0
    open(page)
    scrollTo(0, 0)
  }
  /** Alamat pool atau token. Laporannya mengikuti pool yang dibuka. */
  const inspect = (address: string, tab: TokenTab = "overview") => {
    if (route.page !== "token") listScroll.current = scrollY
    setListPage(list)
    go({ page: "token", address, tab })
  }
  const select: SelectPool = ({ pool }, tab) => inspect(pool.address, tab)
  // Hanya pool yang diklik dari daftar yang boleh tampil duluan; alamat token menunggu laporannya selesai.
  const listed = (list === "watchlist" ? watched.data : screen.data)?.pools ?? []
  const clicked = route.page === "token" ? listed.find(({ pool }) => pool.address === route.address) : undefined
  const known = clicked === undefined ? [] : listed.filter(({ pool }) => pool.base.address === clicked.pool.base.address)
  const selected = route.page === "token" ? route.address : null

  const tabs = (
    <>
      <button type="button" aria-current={list === "screen" ? "page" : undefined} onClick={() => switchTo("screen")}><Icon name="screen" />Screening</button>
      <button type="button" aria-current={list === "radar" ? "page" : undefined} onClick={() => switchTo("radar")}>
        <Icon name="radar" />Radar{radar.data === null || radar.data.hits.length === 0 ? null : <span key={radar.data.hits.length} className="count">{radar.data.hits.length}</span>}
      </button>
      <button type="button" aria-current={list === "watchlist" ? "page" : undefined} onClick={() => switchTo("watchlist")}><Icon name="star" />Watchlist</button>
    </>
  )

  return (
    <div className={`app${route.page === "token" ? " has-token" : hasOpenedReport.current ? " is-back" : ""}`}>
      <header className="topbar">
        <button type="button" className="brand" onClick={() => switchTo("screen")}><img src={icon} alt="" />Binar</button>
        <nav aria-label={say("Halaman", "Pages")}>{tabs}</nav>
        <button type="button" className="search-button" aria-label={say("Cari token atau pool", "Search tokens or pools")} onClick={() => setIsSearching(true)}><Icon name="search" /><span>{say("Cari token atau pool", "Search tokens or pools")}</span><kbd>/</kbd></button>
        <AlertsButton />
        <LanguageSwitch />
      </header>
      <main className="list-pane" {...listHold.handlers}>
        <ProgressLine isActive={remotes[list].isRefreshing} />
        {list === "radar"
          ? <RadarPage remote={radar} onSelect={select} />
          : list === "watchlist"
            ? <WatchlistPage remote={watched} watchlist={watchlist} selected={selected} onSelect={select} onInspect={inspect} />
            : <ScreenPage remote={screen} selected={selected} onSelect={select} />}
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

const container = document.getElementById("root")
if (container !== null) {
  // Root yang sama dipakai lagi saat hot reload, supaya isi halaman tidak hilang.
  const root: Root = import.meta.hot.data.root ??= createRoot(container)
  root.render(<StrictMode><App /></StrictMode>)
}
