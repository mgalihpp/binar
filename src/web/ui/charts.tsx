import { useMemo, useState } from "react"
import type { Bin, BinLiquidity } from "../../domain/OnChain.ts"
import type { Pool } from "../../domain/Pool.ts"
import { price, usd } from "../../report/format.ts"
import { Bone } from "./parts.tsx"
import { say } from "../../report/language.ts"

/** Angka nol berarti pool belum lahir pada titik itu. */
export const Sparkline = ({ height, points, width }: { points: ReadonlyArray<number>; width: number; height: number }) => {
  const values = points.filter((value) => value > 0)
  const [first, last] = [values[0], values.at(-1)]
  if (first === undefined || last === undefined || values.length < 2) return null
  const low = Math.min(...values)
  const span = Math.max(...values) - low || 1
  const line = values
    .map((value, i) => `${((i / (values.length - 1)) * (width - 4) + 2).toFixed(1)},${(height - 3 - ((value - low) / span) * (height - 6)).toFixed(1)}`)
    .join(" ")
  return (
    <svg className={`sparkline ${last >= first ? "good" : "bad"}`} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={line} />
    </svg>
  )
}

const BARS = 60

interface Bar {
  readonly low: number
  readonly high: number
  readonly baseValue: number
  readonly quoteValue: number
  readonly isActive: boolean
}

/** Bin digabung agar seluruh likuiditas di sekitar harga aktif muat di layar sempit. */
const toBars = ({ activeBin, bins }: BinLiquidity): ReadonlyArray<Bar> => {
  const active = bins.findIndex(({ id }) => id === activeBin)
  const filled = bins.flatMap(({ value }, i) => (value > 0 ? [i] : []))
  const reach = Math.max(10, active - (filled[0] ?? active), (filled.at(-1) ?? active) - active)
  const size = Math.max(1, Math.ceil((reach * 2 + 1) / BARS))
  const start = active - Math.floor(size / 2) - Math.floor(BARS / 2) * size
  return Array.from({ length: BARS + 1 }, (_, i) => bins.slice(Math.max(0, start + i * size), Math.max(0, start + (i + 1) * size)))
    .filter((group): group is [Bin, ...Array<Bin>] => group.length > 0)
    .map((group) => ({
      low: group[0].price,
      high: group.at(-1)?.price ?? group[0].price,
      baseValue: group.reduce((sum, bin) => sum + bin.baseAmount * bin.price, 0),
      quoteValue: group.reduce((sum, bin) => sum + bin.quoteAmount, 0),
      isActive: group.some(({ id }) => id === activeBin)
    }))
}

/** Tinggi batang contoh membentuk bukit di sekitar harga aktif. */
const SKELETON_BARS = Array.from({ length: BARS }, (_, i) => 25 + 65 * Math.exp(-(((i - BARS / 2) / 16) ** 2)))

export const LiquiditySkeleton = () => (
  <figure className="liquidity" aria-hidden="true">
    <figcaption><span><Bone>{say("Harga aktif 0.0001 sampai 0.0002 SOL", "Active price 0.0001 to 0.0002 SOL")}</Bone></span><span><Bone>{say("$3.28K likuiditas", "$3.28K liquidity")}</Bone></span></figcaption>
    <div className="bars">{SKELETON_BARS.map((height, i) => <div key={i} className="bar"><i className="bone" style={{ height: `${height}%` }} /></div>)}</div>
    <div className="axis"><Bone>0.0001</Bone><Bone>0.0002</Bone></div>
    <div className="legend"><span><Bone>{say("SOL, menunggu harga turun", "SOL, waiting for a lower price")}</Bone></span><span><Bone>{say("TOKEN, menunggu harga naik", "TOKEN, waiting for a higher price")}</Bone></span></div>
  </figure>
)

export const LiquidityChart = ({ liquidity, pool }: { liquidity: BinLiquidity; pool: Pool }) => {
  const bars = useMemo(() => toBars(liquidity), [liquidity])
  const [selected, setSelected] = useState<number | null>(null)
  const peak = Math.max(...bars.map(({ baseValue, quoteValue }) => baseValue + quoteValue), Number.EPSILON)
  const activeIndex = bars.findIndex(({ isActive }) => isActive)
  const shown = bars[selected ?? activeIndex]
  const toUsd = (value: number) => usd(value * pool.quote.priceUsd)
  if (shown === undefined) return <p className="muted">{say("Belum ada likuiditas di sekitar harga aktif.", "No liquidity around the active price yet.")}</p>
  return (
    <figure className="liquidity">
      <figcaption>
        <span>
          {selected === null || shown.isActive ? say("Harga aktif", "Active price") : say("Harga", "Price")}{" "}
          <b>{price(shown.low)}</b>{shown.high > shown.low ? ` ${say("sampai", "to")} ${price(shown.high)}` : ""} {pool.quote.symbol}
        </span>
        <span><b>{toUsd(shown.baseValue + shown.quoteValue)}</b> {say("likuiditas", "liquidity")}</span>
      </figcaption>
      <div className="bars" onPointerLeave={() => setSelected(null)}>
        {bars.map(({ baseValue, isActive, low, quoteValue }, i) => (
          <div
            key={low}
            className={`bar${isActive ? " active" : ""}${selected === i ? " selected" : ""}`}
            onPointerEnter={() => setSelected(i)}
            onPointerDown={() => setSelected(i)}
          >
            <i className="base" style={{ height: `${(baseValue / peak) * 100}%` }} />
            <i className="quote" style={{ height: `${(quoteValue / peak) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axis"><span>{price(bars[0]?.low ?? 0)}</span><span>{price(bars.at(-1)?.high ?? 0)}</span></div>
      <div className="legend">
        <span><i className="quote" />{pool.quote.symbol}, {say("menunggu harga turun", "waiting for a lower price")}</span>
        <span><i className="base" />{pool.base.symbol}, {say("menunggu harga naik", "waiting for a higher price")}</span>
      </div>
    </figure>
  )
}
