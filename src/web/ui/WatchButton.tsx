import type { Pool } from "../../domain/Pool.ts"
import { words } from "../../domain/Words.ts"
import { Icon } from "./parts.tsx"
import { showNotice } from "./TradeAlerts.tsx"
import { useWatchToggle } from "./watchlist.ts"

/** Tombol bintang untuk pool yang sedang dilihat atau dipilih. */
export const WatchButton = ({ pool }: { pool: Pool }) => {
  const { isFull, isWatched, label, toggle } = useWatchToggle(pool)
  const save = () => {
    toggle()
    showNotice({
      title: isWatched ? words("Dihapus dari watchlist", "Removed from watchlist") : words("Ditambahkan ke watchlist", "Added to watchlist"),
      text: pool.name,
      token: pool.base
    })
  }
  return (
    <button type="button" className="watch-button" aria-pressed={isWatched} aria-label={`${label}: ${pool.name}`} title={label} disabled={isFull} onClick={save}>
      <Icon name="star" />
    </button>
  )
}
