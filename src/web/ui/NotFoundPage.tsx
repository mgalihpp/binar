import type { MouseEvent } from "react"
import { say } from "../../report/language.ts"
import { AlertsButton } from "./AlertsSheet.tsx"
import type { ListPage } from "./data.ts"
import icon from "./icon.svg"
import { LanguageSwitch, memoLocalized as memo } from "./language.tsx"
import { Icon } from "./parts.tsx"

interface NotFoundPageProps {
  readonly onNavigate: (page: ListPage) => void
  readonly onSearch: () => void
}

const isPlainClick = (event: MouseEvent<HTMLAnchorElement>): boolean =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

const hrefOf = (page: ListPage): string => (page === "screen" ? "/" : `/${page}`)

export const NotFoundPage = memo(({ onNavigate, onSearch }: NotFoundPageProps) => {
  const open = (event: MouseEvent<HTMLAnchorElement>, page: ListPage) => {
    if (!isPlainClick(event)) return
    event.preventDefault()
    onNavigate(page)
  }

  const links: ReadonlyArray<{
    readonly page: ListPage
    readonly icon: "screen" | "radar" | "star"
    readonly label: string
    readonly note: string
  }> = [
    {
      page: "screen",
      icon: "screen",
      label: "Screening",
      note: say("Pool Meteora DLMM teratas & terverifikasi", "Top verified Meteora DLMM pools")
    },
    {
      page: "radar",
      icon: "radar",
      label: "Radar",
      note: say("Lonjakan volume, LP rush, dan pool baru", "Volume spikes, LP rush, and new pools")
    },
    {
      page: "watchlist",
      icon: "star",
      label: "Watchlist",
      note: say("Pool dan token yang kamu simpan", "Pools and tokens you saved")
    }
  ]

  return (
    <section className="not-found" aria-labelledby="not-found-title">
      <header className="not-found-bar only-narrow">
        <a href="/" className="brand" onClick={(event) => open(event, "screen")}>
          <img src={icon} alt="" />Tideonix
        </a>
        <div className="not-found-bar-actions">
          <AlertsButton />
          <LanguageSwitch />
        </div>
      </header>

      <div className="not-found-card">
        <div className="not-found-visual" aria-hidden="true">
          <span className="not-found-glow" />
          <span className="not-found-code">404</span>
        </div>

        <h1 id="not-found-title">{say("Halaman tidak ditemukan", "Page not found")}</h1>
        <p className="not-found-copy muted">
          {say(
            "Alamat ini mungkin salah ketik, sudah dipindahkan, atau sudah tidak tersedia.",
            "This address may be mistyped, moved, or no longer available."
          )}
        </p>

        <div className="not-found-actions">
          <a href="/" className="button primary" onClick={(event) => open(event, "screen")}>
            <Icon name="screen" />
            {say("Kembali ke Screening", "Back to Screening")}
          </a>
          <button type="button" className="button" onClick={onSearch}>
            <Icon name="search" />
            {say("Cari token atau pool", "Search tokens or pools")}
          </button>
        </div>

        <nav className="not-found-links" aria-label={say("Halaman utama", "Main pages")}>
          {links.map((item) => (
            <a key={item.page} href={hrefOf(item.page)} className="not-found-link" onClick={(event) => open(event, item.page)}>
              <span className="not-found-link-icon"><Icon name={item.icon} /></span>
              <span className="stack">
                <b>{item.label}</b>
                <span className="sub">{item.note}</span>
              </span>
              <Icon name="down" />
            </a>
          ))}
        </nav>
      </div>
    </section>
  )
})
