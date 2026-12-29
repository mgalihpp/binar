import { type ComponentProps, StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { memoLocalized as memo } from "./language.tsx"
import { createRoot, type Root } from "react-dom/client"
import type { PoolAssessment } from "../../domain/Assessment.ts"
import type { RadarResult } from "../../domain/Radar.ts"
import type { PoolsResult, ScreenResult, TokenBinsPart, TokenHoldersPart, TokenLpsPart, TokenSummary } from "../../domain/Report.ts"
import { words } from "../../domain/Words.ts"
import { type ListPage, type SelectPool, type TokenTab, useHold, useRemote, useRoute } from "./data.ts"
import { DetailDialog, useDrawerListScroll } from "./DetailDialog.tsx"
import icon from "./icon.svg"
import { WIDE } from "./motion.ts"
import { Icon, ProgressLine } from "./parts.tsx"
import { NotFoundPage } from "./NotFoundPage.tsx"
import { RadarPage } from "./RadarPage.tsx"
import { AlertsButton } from "./AlertsSheet.tsx"
import { SearchSheet } from "./SearchSheet.tsx"
import { saveIdentity } from "./recent.ts"
import { type Filters, loadFilters, saveFilters, screenApiUrl } from "./poolFilters.ts"
import { ScreenPage } from "./ScreenPage.tsx"
import { TokenPage, type ReportSection, type TokenSections } from "./TokenPage.tsx"
import { TradeAlerts } from "./TradeAlerts.tsx"
import { useWatchlist } from "./watchlist.ts"
import { WatchlistPage } from "./WatchlistPage.tsx"
import { say } from "../../report/language.ts"
import { LanguageSwitch, useLanguage } from "./language.tsx"
import { useDocumentMeta } from "./documentMeta.ts"
import { homeCopy, notFoundCopy, radarCopy, tokenCopy, watchlistCopy } from "../seo.ts"

const EMPTY_POOLS: ReadonlyArray<PoolAssessment> = []

const NO_POOL_REASON = words("Token ini belum punya pool Meteora DLMM.", "This token has no Meteora DLMM pool yet.")
const NO_PRO_BINS_REASON = words("Peta likuiditas belum tersedia untuk DLMM Pro.", "The liquidity map isn't available for DLMM Pro yet.")
const NO_PRO_LPS_REASON = words("Daftar LP belum tersedia untuk DLMM Pro.", "The LP list isn't available for DLMM Pro yet.")

// Di-memo: perubahan data daftar di belakang dialog tidak boleh me-render ulang laporan yang terbuka.
const TokenRoute = memo(({ address, onBack, ...props }: { address: string } & Omit<ComponentProps<typeof TokenPage>, "remote" | "sections" | "chosen" | "onChoose">) => {
  // Berlangganan bahasa sendiri: memo tidak boleh menahan teks lama saat bahasa diganti dari App.
  const language = useLanguage()
  const hold = useHold()
  const [chosen, choose] = useState(address)
  const summary = useRemote<TokenSummary>(`/api/token/${encodeURIComponent(chosen)}?part=summary`, hold)
  const summaryData = summary.data
  const mint = summaryData?.mint ?? null
  const focusPool = summaryData?.focus?.pool ?? null
  const dlmmAddress = focusPool?.kind === "dlmm" ? focusPool.address : null

  const holdersRemote = useRemote<TokenHoldersPart>(mint === null ? null : `/api/token/${encodeURIComponent(mint)}?part=holders`, hold)
  const binsRemote = useRemote<TokenBinsPart>(dlmmAddress === null ? null : `/api/token/${encodeURIComponent(dlmmAddress)}?part=bins`, hold)
  const lpsRemote = useRemote<TokenLpsPart>(dlmmAddress === null ? null : `/api/token/${encodeURIComponent(dlmmAddress)}?part=lps`, hold)

  const reloadAll = useCallback(() => {
    summary.reload()
    holdersRemote.reload()
    binsRemote.reload()
    lpsRemote.reload()
  }, [summary.reload, holdersRemote.reload, binsRemote.reload, lpsRemote.reload])

  const remote = useMemo(
    () => ({
      ...summary,
      reload: reloadAll
    }),
    [summary, reloadAll]
  )

  const sections = useMemo<TokenSections>(() => {
    const holders: ReportSection<"holders"> = holdersRemote.data !== null
      ? holdersRemote.data.holders
      : holdersRemote.error !== null
        ? { status: "unavailable", reason: holdersRemote.error }
        : "loading"
    const labels: ReportSection<"labels"> = holdersRemote.data !== null
      ? holdersRemote.data.labels
      : holdersRemote.error !== null
        ? { status: "unavailable", reason: holdersRemote.error }
        : "loading"
    const bins: ReportSection<"bins"> = summaryData === null
      ? "loading"
      : focusPool === null
        ? { status: "unavailable", reason: NO_POOL_REASON }
        : focusPool.kind === "dlmm_pro"
          ? { status: "unavailable", reason: NO_PRO_BINS_REASON }
          : binsRemote.data !== null
            ? binsRemote.data.bins
            : binsRemote.error !== null
              ? { status: "unavailable", reason: binsRemote.error }
              : "loading"
    const lps: ReportSection<"lps"> = summaryData === null
      ? "loading"
      : focusPool === null
        ? { status: "unavailable", reason: NO_POOL_REASON }
        : focusPool.kind === "dlmm_pro"
          ? { status: "unavailable", reason: NO_PRO_LPS_REASON }
          : lpsRemote.data !== null
            ? lpsRemote.data.lps
            : lpsRemote.error !== null
              ? { status: "unavailable", reason: lpsRemote.error }
              : "loading"
    return { holders, labels, bins, lps }
  }, [summaryData, focusPool, holdersRemote.data, holdersRemote.error, binsRemote.data, binsRemote.error, lpsRemote.data, lpsRemote.error])

  const isAnyLoading = summary.isLoading || holdersRemote.isLoading || binsRemote.isLoading || lpsRemote.isLoading
  const isAnyRefreshing = summary.isRefreshing || holdersRemote.isRefreshing || binsRemote.isRefreshing || lpsRemote.isRefreshing

  useDocumentMeta(summaryData === null ? null : tokenCopy({ address: chosen, lang: language, report: summaryData }))
  useEffect(() => {
    if (summaryData !== null) saveIdentity(address, summaryData)
  }, [address, summaryData])
  return (
    <DetailDialog label={say("Laporan token", "Token report")} hold={hold} onClose={onBack}>
      {(close) => (
        <>
          <ProgressLine isActive={isAnyLoading || isAnyRefreshing} />
          <TokenPage remote={remote} sections={sections} chosen={chosen} onChoose={choose} onBack={close} {...props} />
        </>
      )}
    </DetailDialog>
  )
})

/** Cuma jumlah hit radar yang berubah-ubah di sini; sisanya dari alamat halaman aktif. */
const Tabs = memo(({ active, hits, onSwitch }: { active: ListPage | null; hits: number; onSwitch: (page: ListPage) => void }) => (
  <>
    <button type="button" aria-current={active === "screen" ? "page" : undefined} onClick={() => onSwitch("screen")}><Icon name="screen" />Screening</button>
    <button type="button" aria-current={active === "radar" ? "page" : undefined} onClick={() => onSwitch("radar")}>
      <Icon name="radar" />Radar{hits === 0 ? null : <span key={hits} className="count">{hits}</span>}
    </button>
    <button type="button" aria-current={active === "watchlist" ? "page" : undefined} onClick={() => onSwitch("watchlist")}><Icon name="star" />Watchlist</button>
  </>
))

const FILTER_DEBOUNCE_MS = 400

const useDebounced = <A,>(value: A, delayMs: number): A => {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    if (debounced === value) return
    const timer = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, debounced, delayMs])
  return debounced
}

const App = () => {
  const language = useLanguage()
  const { go, route, showTab } = useRoute()
  const listHold = useHold()
  const [listPage, setListPage] = useState<ListPage>(route.page === "token" || route.page === "not_found" ? "screen" : route.page)
  const [isSearching, setIsSearching] = useState(false)
  const [screenFilters, setScreenFilters] = useState(() => loadFilters("tideonix.filters"))
  const screenUrl = useDebounced(screenApiUrl(screenFilters), FILTER_DEBOUNCE_MS)
  const screen = useRemote<ScreenResult>(screenUrl, listHold)
  const updateScreenFilters = useCallback((next: Filters) => {
    setScreenFilters(next)
    saveFilters("tideonix.filters", next)
  }, [])
  const radar = useRemote<RadarResult>("/api/radar", listHold)
  const list: ListPage | null = route.page === "token" ? listPage : route.page === "not_found" ? null : route.page
  useDocumentMeta(route.page === "token"
    ? null
    : route.page === "not_found"
      ? { ...notFoundCopy(language), robots: "noindex,follow" }
      : list === "watchlist"
        ? { ...watchlistCopy(language), robots: "noindex,follow" }
        : list === "radar" ? radarCopy(language) : homeCopy(language))
  const watchlist = useWatchlist()
  const watched = useRemote<PoolsResult>(
    list === "watchlist" && watchlist.length > 0 ? `/api/pools?addresses=${watchlist.map(({ address }) => address).join()}` : null,
    listHold
  )
  const remotes = { screen, radar, watchlist: watched }

  // Daftar hanya bergeser masuk saat kembali dari laporan, bukan saat aplikasi pertama dibuka.
  const hasOpenedReport = useRef(false)
  if (route.page === "token") hasOpenedReport.current = true
  useDrawerListScroll(route.page === "token")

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
  const navigation = useRef({ list: list ?? listPage, isReport: route.page === "token" })
  navigation.current = { list: list ?? listPage, isReport: route.page === "token" }
  const shownRoute = useRef(route)

  // Di layar sempit daftar dan laporan bergantian memakai scroll halaman yang sama.
  useLayoutEffect(() => {
    const shown = shownRoute.current
    shownRoute.current = route
    const isSameReport = shown.page === "token" && route.page === "token" && shown.address === route.address
    if (shown === route || isSameReport) return
    if (!matchMedia(WIDE).matches) scrollTo(0, route.page === "token" ? 0 : listScroll.current)
  }, [route])

  // Callback stabil: halaman daftar dan laporan yang di-memo hanya dirender ulang bila propnya benar-benar berubah.
  const open = useCallback((page: ListPage) => {
    setListPage(page)
    go({ page })
  }, [go])
  const switchTo = useCallback((page: ListPage) => {
    listScroll.current = 0
    open(page)
    scrollTo(0, 0)
  }, [open])
  /** Alamat pool atau token. Laporannya mengikuti pool yang dibuka. */
  const inspect = useCallback((address: string, tab: TokenTab = "overview") => {
    const { isReport, list: currentList } = navigation.current
    if (!isReport) listScroll.current = scrollY
    setListPage(currentList)
    go({ page: "token", address, tab })
  }, [go])
  const select = useCallback<SelectPool>(({ pool }, tab) => inspect(pool.address, tab), [inspect])
  const backToList = useCallback(() => open(listPage), [open, listPage])
  const closeSearch = useCallback(() => setIsSearching(false), [])
  const openSearch = useCallback(() => setIsSearching(true), [])
  // Hanya pool yang diklik dari daftar yang boleh tampil duluan; alamat token menunggu laporannya selesai.
  const listed = (list === "watchlist" ? watched.data : screen.data)?.pools ?? EMPTY_POOLS
  const selectedAddress = route.page === "token" ? route.address : null
  const known = useMemo(() => {
    if (selectedAddress === null) return EMPTY_POOLS
    const clicked = listed.find(({ pool }) => pool.address === selectedAddress)
    return clicked === undefined ? EMPTY_POOLS : listed.filter(({ pool }) => pool.base.address === clicked.pool.base.address)
  }, [listed, selectedAddress])
  // Drawer desktop menimpa sisi kanan, jadi baris yang terbuka tetap ditandai tanpa menggeser daftar.
  const selected = selectedAddress
  const hits = radar.data?.hits.length ?? 0

  return (
    <div className={`app${route.page === "token" ? " has-token" : hasOpenedReport.current ? " is-back" : ""}`}>
      <header className="topbar">
        <button type="button" className="brand" onClick={() => switchTo("screen")}><img src={icon} alt="" />Tideonix</button>
        <nav aria-label={say("Halaman", "Pages")}><Tabs active={list} hits={hits} onSwitch={switchTo} /></nav>
        <button type="button" className="search-button" aria-label={say("Cari token atau pool", "Search tokens or pools")} onClick={openSearch}><Icon name="search" /><span>{say("Cari token atau pool", "Search tokens or pools")}</span><kbd>/</kbd></button>
        <AlertsButton />
        <LanguageSwitch />
      </header>
      <main className="list-pane" {...listHold.handlers}>
        <ProgressLine isActive={list === null ? false : remotes[list].isRefreshing} />
        {route.page === "not_found"
          ? <NotFoundPage onNavigate={switchTo} onSearch={openSearch} />
          : list === "radar"
            ? <RadarPage remote={radar} onSelect={select} />
            : list === "watchlist"
              ? <WatchlistPage remote={watched} watchlist={watchlist} selected={selected} onSelect={select} onInspect={inspect} />
              : <ScreenPage remote={screen} filters={screenFilters} onFiltersChange={updateScreenFilters} selected={selected} onSelect={select} />}
      </main>
      {route.page === "token"
        ? <TokenRoute key={route.address} address={route.address} tab={route.tab} onTab={showTab} alert={route.alert} known={known} onBack={backToList} />
        : null}
      <div className="dock">
        <nav className="tabbar" aria-label={say("Halaman", "Pages")}><Tabs active={list} hits={hits} onSwitch={switchTo} /></nav>
        <button type="button" className="search-fab" aria-label={say("Cari token atau pool", "Search tokens or pools")} onClick={openSearch}><Icon name="search" /></button>
      </div>
      {isSearching ? <SearchSheet pools={screen.data?.pools ?? null} onClose={closeSearch} onInspect={inspect} /> : null}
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
