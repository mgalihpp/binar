import { type ComponentProps, StrictMode, useLayoutEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import type { PoolAssessment } from "../../domain/Assessment.ts"
import type { RadarResult } from "../../domain/Radar.ts"
import type { ScreenResult, TokenReport } from "../../domain/Report.ts"
import { type Route, useHold, useRemote, useRoute } from "./data.ts"
import icon from "./icon.svg"
import { Icon } from "./parts.tsx"
import { RadarPage } from "./RadarPage.tsx"
import { SearchSheet } from "./SearchSheet.tsx"
import { ScreenPage } from "./ScreenPage.tsx"
import { TokenPage } from "./TokenPage.tsx"
import { say } from "../../report/language.ts"
import { LanguageSwitch, useLanguage } from "./language.tsx"

const TokenRoute = ({ address, ...props }: { address: string } & Omit<ComponentProps<typeof TokenPage>, "remote">) => {
  const hold = useHold()
  const remote = useRemote<TokenReport>(`/api/token/${encodeURIComponent(address)}`, hold)
  return <aside className="detail-pane" aria-label={say("Laporan token", "Token report")} {...hold.handlers}><TokenPage remote={remote} {...props} /></aside>
}

const App = () => {
  useLanguage()
  const [route, go] = useRoute()
  const listHold = useHold()
  const [listPage, setListPage] = useState<"screen" | "radar">(route.page === "radar" ? "radar" : "screen")
  const [isSearching, setIsSearching] = useState(false)
  const [preferredPool, setPreferredPool] = useState<string | null>(null)
  const screen = useRemote<ScreenResult>("/api/screen", listHold)
  const radar = useRemote<RadarResult>("/api/radar", listHold)
  const list = route.page === "token" ? listPage : route.page

  // Daftar hanya bergeser masuk saat kembali dari laporan, bukan saat aplikasi pertama dibuka.
  const hasOpenedReport = useRef(false)
  if (route.page === "token") hasOpenedReport.current = true

  const listScroll = useRef(0)
  const shownRoute = useRef(route)

  // Di layar sempit daftar dan laporan bergantian memakai scroll halaman yang sama.
  useLayoutEffect(() => {
    if (shownRoute.current === route) return
    shownRoute.current = route
    if (!matchMedia("(min-width: 1100px)").matches) scrollTo(0, route.page === "token" ? 0 : listScroll.current)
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
  const inspect = (address: string, pool: string | null) => {
    if (route.page !== "token") listScroll.current = scrollY
    setListPage(list)
    setPreferredPool(pool)
    const next: Route = { page: "token", address }
    go(next)
  }
  const select = ({ pool }: PoolAssessment) => inspect(pool.base.address, pool.address)
  const known = route.page === "token" ? screen.data?.pools.filter(({ pool }) => pool.base.address === route.address || pool.address === route.address) ?? [] : []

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
        <button type="button" className="search-button" onClick={() => setIsSearching(true)}><Icon name="search" />{say("Cari token atau pool", "Search tokens or pools")}</button>
        <LanguageSwitch />
      </header>
      <main className="list-pane" {...listHold.handlers}>
        {list === "radar"
          ? <RadarPage remote={radar} onSelect={select} />
          : <ScreenPage remote={screen} selectedMint={route.page === "token" ? route.address : null} onSelect={select} />}
      </main>
      {route.page === "token"
        ? <TokenRoute key={route.address + preferredPool} address={route.address} preferredPool={preferredPool ?? route.address} known={known} onBack={() => open(listPage)} />
        : null}
      <div className="dock">
        <nav className="tabbar" aria-label={say("Halaman", "Pages")}>{tabs}</nav>
        <button type="button" className="search-fab" aria-label={say("Cari token atau pool", "Search tokens or pools")} onClick={() => setIsSearching(true)}><Icon name="search" /></button>
      </div>
      {isSearching ? <SearchSheet pools={screen.data?.pools ?? null} onClose={() => setIsSearching(false)} onInspect={inspect} /> : null}
    </div>
  )
}

const root = document.getElementById("root")
if (root !== null) createRoot(root).render(<StrictMode><App /></StrictMode>)
