import { useMemo, useRef, useState } from "react"
import type { PoolAssessment } from "../../domain/Assessment.ts"
import type { Pool } from "../../domain/Pool.ts"
import { shortAddress } from "../../report/format.ts"
import { Bone, FeeBadge, Icon, PoolIcons, PoolName, StepBadge, TokenIcon, TvlBadge, VerdictBadge } from "./parts.tsx"
import { clearRecent, loadRecent, recentAddress, recentPool, type RecentSearch, saveRecent } from "./recent.ts"
import { Sheet } from "./Sheet.tsx"
import { say } from "../../report/language.ts"

const ADDRESS = /[1-9A-HJ-NP-Za-km-z]{32,44}/
const MAX_RESULTS = 30

/** Nama mencari token, satu baris per token diwakili pool terbaiknya. Alamat bisa milik token maupun pool. */
const search = (pools: ReadonlyArray<PoolAssessment>, query: string, address: string | undefined): ReadonlyArray<PoolAssessment> => {
  if (address !== undefined) return pools.filter(({ pool }) => pool.address === address || pool.base.address === address).slice(0, MAX_RESULTS)
  const seen = new Set<string>()
  return pools.filter(({ pool: { base } }) => {
    const isMatch = base.symbol.toLowerCase().includes(query) || base.name.toLowerCase().includes(query)
    return isMatch && !seen.has(base.address) && seen.add(base.address)
  }).slice(0, MAX_RESULTS)
}

const ResultSkeleton = () => (
  <li className="result" aria-hidden="true">
    <i className="token-icon bone" />
    <span className="stack"><b className="name"><Bone>TOKEN</Bone></b><span className="sub"><Bone>{say("Nama token, TVL $100K", "Token name, TVL $100K")}</Bone></span></span>
    <span className="badge bone">{say("Pantau dulu", "Watch first")}</span>
  </li>
)

interface SearchSheetProps {
  /** Null selama screening pertama belum selesai. */
  readonly pools: ReadonlyArray<PoolAssessment> | null
  readonly onClose: () => void
  readonly onInspect: (address: string) => void
}

export const SearchSheet = ({ onClose, onInspect, pools }: SearchSheetProps) => {
  const [text, setText] = useState("")
  const [recent, setRecent] = useState(loadRecent)
  const input = useRef<HTMLInputElement>(null)
  const address = ADDRESS.exec(text)?.[0]
  const query = text.trim().toLowerCase()
  const results = useMemo(() => (pools === null ? [] : search(pools, query, address)), [pools, query, address])

  const paste = async () => {
    try {
      setText((await navigator.clipboard.readText()).trim())
    } catch {
      // Izin clipboard ditolak: fokuskan kolomnya supaya tetap bisa ditempel manual.
      input.current?.focus()
    }
  }

  return (
    <Sheet title={say("Cari token atau pool", "Search tokens or pools")} className="search-sheet" onClose={onClose}>
      {(close) => {
        const open = (entry: RecentSearch) => {
          saveRecent(entry)
          close()
          onInspect(entry.address)
        }
        const openPool = (pool: Pool) =>
          open(address === undefined ? { address: pool.address, symbol: pool.base.symbol, icon: pool.base.icon, note: "" } : recentPool(pool))
        const first = results[0]?.pool
        return (
          <>
            <form
              role="search"
              onSubmit={(event) => {
                event.preventDefault()
                if (query !== "" && first !== undefined) openPool(first)
                else if (address !== undefined) open(recentAddress(address))
              }}
            >
              <Icon name="search" />
              <input
                ref={input}
                type="search"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="search"
                aria-label={say("Nama, alamat token atau pool", "Name, token or pool address")}
                placeholder={say("Nama atau alamat", "Name or address")}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
              {/* Clipboard hanya ada di HTTPS dan localhost. preventDefault menjaga fokus kolom tidak berpindah ke tombol. */}
              {navigator.clipboard === undefined ? null : (
                <button type="button" className="paste" onMouseDown={(event) => event.preventDefault()} onClick={paste}>
                  <Icon name="paste" />{say("Tempel", "Paste")}
                </button>
              )}
            </form>
            <ul className="results" aria-busy={pools === null}>
              {query === "" && recent.length > 0 ? (
                <li className="recent">
                  <div className="recent-head">
                    <h3>{say("Terakhir dicari", "Recent searches")}</h3>
                    <button type="button" onClick={() => { clearRecent(); setRecent([]) }}>{say("Hapus", "Clear")}</button>
                  </div>
                  <ul>
                    {recent.map((entry) => (
                      <li key={entry.address}>
                        <button type="button" title={entry.address} onClick={() => open(entry)}>
                          {entry.quote === undefined ? <TokenIcon token={entry} /> : <PoolIcons pool={{ base: entry, quote: entry.quote }} />}{entry.symbol}{entry.note === "" ? null : <small>{entry.note}</small>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ) : null}
              {address !== undefined && results.length === 0 ? (
                <li>
                  <button type="button" className="result" onClick={() => open(recentAddress(address))}>
                    <span className="token-icon result-icon"><Icon name="search" /></span>
                    <span className="stack"><b className="name">{say("Cek alamat ini", "Check this address")}</b><span className="sub">{shortAddress(address)}</span></span>
                  </button>
                </li>
              ) : null}
              {address === undefined && pools === null ? Array.from({ length: 8 }, (_, i) => <ResultSkeleton key={i} />) : null}
              {results.map(({ pool, verdict }) => (
                  <li key={pool.address}>
                    <button type="button" className="result" onClick={() => openPool(pool)}>
                      {address === undefined ? <TokenIcon token={pool.base} /> : <PoolIcons pool={pool} />}
                      <span className="stack">{address === undefined ? <b className="name">{pool.base.symbol}</b> : <PoolName pool={pool} />}<span className="sub">{address === undefined ? null : <><StepBadge pool={pool} /><FeeBadge pool={pool} /></>}<TvlBadge pool={pool} />{address === undefined ? pool.base.name : null}</span></span>
                      <VerdictBadge verdict={verdict} />
                    </button>
                  </li>
                ))}
              {address === undefined && pools !== null && results.length === 0 ? <li className="no-result">{say("Tidak ketemu. Coba tempel alamat token atau pool-nya.", "Nothing found. Try pasting the token or pool address.")}</li> : null}
            </ul>
          </>
        )
      }}
    </Sheet>
  )
}
