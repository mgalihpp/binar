import { type BubbleLayout } from "./bubbleLayout.ts"
import { separateBubbles } from "./bubbleCollision.ts"
import { useBubbleLayout } from "./useBubbleLayout.ts"
import { useSavedChoice, type SelectPool } from "./data.ts"
import { TokenIcon } from "./parts.tsx"
import type { PoolAssessment } from "../../domain/Assessment.ts"
import { VERDICTS, verdictLabel } from "../../report/summary.ts"
import { say } from "../../report/language.ts"
import { compact, percent, usd } from "../../report/format.ts"
import { type CSSProperties, type PointerEvent, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { PoolWindow } from "../../domain/Pool.ts"
import { activeRangeKeys, filterMetric, type Filters, LABELS } from "./poolFilters.ts"
import { tell } from "../../report/language.ts"
import { type Direction, type RadarSortKey, RADAR_SORT_KEYS, RADAR_SORTS, type SortKey, SORT_KEYS, SORTS, type Sorting } from "./poolSort.ts"
import type { RadarHit } from "../../domain/Radar.ts"
import type { SignalKind } from "../../domain/Radar.ts"
import { words, type Words } from "../../domain/Words.ts"

const BASIC_VIEWS = ["list", "bubbles"] as const
const VIEWS = [...BASIC_VIEWS, "heatmap"] as const
export const usePoolView = (page: string) => useSavedChoice<typeof VIEWS[number]>(`${page}View`, page === "screen" ? VIEWS : BASIC_VIEWS, "list")

export const ViewControl = ({ view, onChange, allowHeatmap = false }: { view: typeof VIEWS[number]; onChange: (view: typeof VIEWS[number]) => void; allowHeatmap?: boolean }) => (
  <div className="view-switch" role="group" aria-label={say("Tampilan", "View")}>
    {(allowHeatmap ? VIEWS : BASIC_VIEWS).map((option) => (
      <button key={option} type="button" aria-label={option === "list" ? say("Daftar", "List") : option === "bubbles" ? say("Peta bubble", "Bubble map") : "Heatmap"} title={option === "list" ? say("Daftar", "List") : option === "bubbles" ? say("Peta bubble", "Bubble map") : "Heatmap"} aria-pressed={view === option} onClick={() => onChange(option)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          {option === "list"
            ? <><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3" cy="6" r="1" /><circle cx="3" cy="12" r="1" /><circle cx="3" cy="18" r="1" /></>
            : option === "bubbles" ? <><circle cx="9" cy="10" r="6" /><circle cx="18" cy="5" r="3" /><circle cx="18" cy="17" r="4" /><circle cx="6" cy="20" r="2" /></>
            : <g fill="currentColor" stroke="none">
              {[[.35, .65, 1], [.8, 1, .55], [1, .5, .3]].flatMap((row, y) => row.map((opacity, x) =>
                <rect key={`${x}-${y}`} x={3 + x * 6.5} y={3 + y * 6.5} width="5" height="5" rx="1" opacity={opacity} />))}
            </g>}
        </svg>
      </button>
    ))}
  </div>
)

export interface BubbleItem {
  readonly assessment: PoolAssessment
  readonly volume: number
  readonly pulse?: PoolWindow
  readonly hit?: RadarHit
}

interface BubbleCriterion {
  readonly key: string
  readonly label: string
  readonly direction: Direction
  readonly read: (item: BubbleItem) => number | null
}

export const screenCriteria = (sorting: Sorting<SortKey>): ReadonlyArray<BubbleCriterion> =>
  SORT_KEYS.flatMap((key) => {
    const direction = sorting[key]
    return direction === undefined || key === "name" || key === "created" ? [] : [{
      key, direction, label: tell(SORTS[key].label),
      read: ({ assessment }: BubbleItem) => {
        const value = SORTS[key].read(assessment)
        return typeof value === "number" ? value : null
      }
    }]
  })

export const radarCriteria = (sorting: Sorting<RadarSortKey>): ReadonlyArray<BubbleCriterion> =>
  RADAR_SORT_KEYS.flatMap((key) => {
    const direction = sorting[key]
    return direction === undefined || key === "created" ? [] : [{
      key: key === "fee" ? "pulseFee" : key === "feeTvl" ? "pulseFeeTvl" : key === "net" ? "pulseNet" : key, direction, label: tell(RADAR_SORTS[key].label),
      read: ({ hit }: BubbleItem) => hit === undefined ? null : RADAR_SORTS[key].read(hit)
    }]
  })

const USD_METRICS = new Set(["tvl", "volume", "marketCap", "pulseVolume", "pulseFee", "pulseNet"])
const PCT_METRICS = new Set(["feeTvl", "lpReturn", "baseFee", "fromHigh", "pulseFeeTvl", "feeDay", "feeHour", "net", "price"])
const metricText = (key: string, value: number | null): string =>
  value === null ? "n/a" : USD_METRICS.has(key) ? usd(value) : PCT_METRICS.has(key) ? percent(value) : compact(value)

const SIGNAL_LABELS: Record<SignalKind, Words> = {
  "volume-spike": words("Volume", "Volume"),
  "lp-rush": words("LP baru", "New LPs"),
  "new-pool": words("Pool baru", "New pool")
}
const SIGNAL_COLORS: Record<SignalKind, string> = {
  "volume-spike": "#56c7f4", "lp-rush": "#b494ff", "new-pool": "#f4ba55"
}
const signalRing = (signals: RadarHit["signals"]): string | undefined => {
  if (signals.length < 2) return undefined
  return `conic-gradient(${signals.map(({ kind }, i) => `${SIGNAL_COLORS[kind]} ${i * 100 / signals.length}% ${(i + 1) * 100 / signals.length}%`).join(", ")})`
}

/** Setiap filter memberi peringkat dengan bobot sama. Batas maksimum saja mengutamakan nilai rendah. */
const measure = (items: ReadonlyArray<BubbleItem>, filters: Filters, now: number, hasPulse: boolean, criteria: ReadonlyArray<BubbleCriterion>) => {
  if (criteria.length > 0) {
    const metrics = criteria.map(({ key, label, direction, read }) => {
      const values = items.map(read)
      const ordered = [...new Set(values.filter((value): value is number => value !== null && Number.isFinite(value)))].toSorted((a, b) => a - b)
      const ranks = new Map(ordered.map((value, i) => [value, ordered.length < 2 ? .5 : direction === "asc" ? 1 - i / (ordered.length - 1) : i / (ordered.length - 1)]))
      return { key, label, values, ranks }
    })
    return { values: items.map((_, i) => ({
      weight: metrics.reduce((sum, { values, ranks }) => sum + (ranks.get(values[i] ?? NaN) ?? 0), 0) / metrics.length,
      caption: metrics[0]!.label,
      value: metricText(metrics[0]!.key, metrics[0]!.values[i] ?? null),
      extra: metrics.length - 1,
      detail: metrics.map(({ key, label, values }) => `${label} ${metricText(key, values[i] ?? null)}`).join(" · ")
    })) }
  }
  if (hasPulse) {
    const strengths = items.map(({ hit }) => {
      const signals = hit?.signals ?? []
      const strongest = signals.toSorted((a, b) => (b.ratio ?? 1) - (a.ratio ?? 1))[0]
      return { strongest, strength: signals.length * 1_000_000 + (strongest?.ratio ?? 1) }
    })
    const low = Math.min(...strengths.map(({ strength }) => strength))
    const high = Math.max(...strengths.map(({ strength }) => strength))
    return { values: strengths.map(({ strongest, strength }) => {
      const caption = strongest === undefined ? say("Sinyal", "Signal") : tell(SIGNAL_LABELS[strongest.kind])
      const value = strongest?.ratio == null ? say("Baru", "New") : `${strongest.ratio.toFixed(1)}×`
      return { weight: high === low ? .5 : (strength - low) / (high - low), caption, value, extra: 0, detail: `${caption} ${value}` }
    }) }
  }
  const keys = activeRangeKeys(filters, hasPulse)
  if (keys.length === 0) {
    const scores = items.map(({ assessment }) => assessment.score)
    const low = Math.min(...scores)
    const high = Math.max(...scores)
    return { label: say("Skor", "Score"), values: items.map(({ assessment }) => ({
      weight: high === low ? .5 : (assessment.score - low) / (high - low),
      caption: say("Skor", "Score"),
      value: assessment.score.toFixed(0),
      extra: 0,
      detail: `${say("Skor", "Score")} ${assessment.score.toFixed(0)}`
    })) }
  }
  const metrics = keys.map((key) => {
    const values = items.map(({ assessment, pulse }) => filterMetric(key, assessment, now, pulse))
    const ordered = [...new Set(values.filter((value): value is number => value !== null && Number.isFinite(value)))].toSorted((a, b) => a - b)
    const range = filters.ranges[key]
    const ascending = range?.min === "" && range.max !== ""
    const ranks = new Map(ordered.map((value, i) => [value, ordered.length < 2 ? .5 : ascending ? 1 - i / (ordered.length - 1) : i / (ordered.length - 1)]))
    return { key, values, ranks }
  })
  return {
    label: keys.map((key) => tell(LABELS[key].label)).join(" + "),
    values: items.map((_, i) => ({
      weight: metrics.reduce((sum, { values, ranks }) => sum + (ranks.get(values[i] ?? NaN) ?? 0), 0) / metrics.length,
      caption: tell(LABELS[metrics[0]!.key].label),
      value: metricText(metrics[0]!.key, metrics[0]!.values[i] ?? null),
      extra: metrics.length - 1,
      detail: metrics.map(({ key, values }) => `${tell(LABELS[key].label)} ${metricText(key, values[i] ?? null)}`).join(" · ")
    }))
  }
}

const useBubbleMotion = (layout: BubbleLayout, width: number, container: RefObject<HTMLDivElement | null>, addresses: ReadonlyArray<string>) => {
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({})
  const currentPositions = useRef(positions)
  const position = (address: string, circle: { x: number; y: number; r: number }) => {
    const saved = currentPositions.current[address] ?? circle
    return { x: Math.max(circle.r, Math.min(width - circle.r, saved.x)), y: Math.max(circle.r, Math.min(layout.height - circle.r, saved.y)) }
  }
  const drag = useRef<{ pointer: number; index: number; address: string; x: number; y: number; nextX: number; nextY: number; startX: number; startY: number; moved: boolean; node: HTMLButtonElement } | null>(null)
  const suppressClick = useRef(false)

  // Hanya bubble yang ditarik diperbarui. Saat diam tidak ada timer atau simulasi.
  const down = (event: PointerEvent<HTMLDivElement>) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(".pool-bubble")
    if (button === null || event.button !== 0) return
    const index = Number(button.dataset.index)
    const circle = layout.circles[index]
    const address = button.dataset.address
    if (circle === undefined || address === undefined) return
    if (!event.isPrimary) return
    // Cegah seleksi teks dan drag gambar bawaan browser sejak pointer ditekan.
    event.preventDefault()
    const { x, y } = position(address, circle)
    suppressClick.current = false
    button.dataset.dragging = "true"
    drag.current = { pointer: event.pointerId, index, address, x, y, nextX: x, nextY: y, startX: event.clientX, startY: event.clientY, moved: false, node: button }
    button.setPointerCapture(event.pointerId)
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (d === null || d.pointer !== event.pointerId) return
    const dx = event.clientX - d.startX
    const dy = event.clientY - d.startY
    if (!d.moved && Math.hypot(dx, dy) <= 5) return
    d.moved = true
    const circle = layout.circles[d.index]
    if (circle === undefined || container.current === null) return
    const x = Math.max(circle.r, Math.min(width - circle.r, d.x + dx))
    const y = Math.max(circle.r, Math.min(layout.height - circle.r, d.y + dy))
    d.nextX = x
    d.nextY = y
    const bubbles = layout.circles.flatMap((c) => {
      const address = addresses[c.index]
      return address === undefined ? [] : [{ address, ...position(address, c), r: c.r }]
    })
    const separated = separateBubbles(bubbles, d.address, x, y, width, layout.height)
    const next = { ...currentPositions.current }
    for (const bubble of separated) next[bubble.address] = { x: bubble.x, y: bubble.y }
    currentPositions.current = next
    setPositions(next)
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (d === null || d.pointer !== event.pointerId) return
    suppressClick.current = d.moved
    delete d.node.dataset.dragging
    drag.current = null
  }
  return { down, move, up, position, suppressClick }
}

const skeletonBubbles = [
  [46, 47, 34], [72, 45, 18], [60, 23, 14], [30, 24, 13], [25, 48, 11],
  [32, 69, 15], [54, 73, 13], [72, 66, 12], [84, 32, 8], [43, 19, 9],
  [20, 34, 8], [18, 58, 8], [24, 75, 8], [42, 80, 8], [65, 82, 8],
  [81, 55, 8], [75, 19, 7], [52, 11, 7], [35, 12, 6], [13, 44, 6], [84, 72, 6]
] as const

const BubbleBones = () => (
  <div className="bubble-bones" aria-hidden="true">
    {skeletonBubbles.map(([x, y, size], index) => (
      <span key={index} style={{ left: `${x}%`, top: `${y}%`, width: `${size}%`, "--bone-delay": `${-index * .08}s` } as CSSProperties} />
    ))}
  </div>
)

export const BubbleSkeleton = () => (
  <section className="bubble-panel" data-mode="screen" aria-busy="true" aria-label={say("Memuat peta bubble", "Loading bubble map")}>
    <div className="bubble-stage"><BubbleBones /></div>
  </section>
)

export const BubbleMap = ({ items, filters, now, criteria, hasPulse = false, maxHeight, onSelect, selected = null }: {
  items: ReadonlyArray<BubbleItem>
  filters: Filters
  now: number
  criteria: ReadonlyArray<BubbleCriterion>
  hasPulse?: boolean
  maxHeight?: number
  onSelect: SelectPool
  selected?: string | null
}) => {
  const container = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(360)
  useLayoutEffect(() => {
    const element = container.current
    if (element === null) return
    const resize = () => setWidth(Math.max(100, Math.floor(element.clientWidth)))
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const measured = useMemo(() => measure(items, filters, now, hasPulse, criteria), [items, filters, now, hasPulse, criteria])
  const weightKey = measured.values.map(({ weight }) => weight).join(",")
  const layoutInput = useMemo(() => ({
    weights: weightKey === "" ? [] : weightKey.split(",").map(Number),
    width,
    ...(maxHeight === undefined ? {} : { maxHeight })
  }), [weightKey, width, maxHeight, hasPulse])
  const layout = useBubbleLayout(layoutInput)
  const details = useMemo(() => new Map(items.map(({ assessment }, i) => [assessment.pool.address, measured.values[i]!])), [items, measured])
  const motion = useBubbleMotion(layout, width, container, items.map(({ assessment }) => assessment.pool.address))
  const waiting = items.length > 0 && layout.circles.length === 0
  return (
    <section className="bubble-panel" data-mode={hasPulse ? "radar" : "screen"} aria-busy={waiting} aria-label={say("Peta bubble pool", "Pool bubble map")}>
      <div className="bubble-stage">
      {waiting ? <BubbleBones /> : null}
      <div className="bubble-cloud" ref={container} style={{ height: waiting ? 0 : layout.height }}
        onPointerDown={motion.down} onPointerMove={motion.move} onPointerUp={motion.up} onPointerCancel={motion.up} onLostPointerCapture={motion.up}
        onDragStart={(event) => event.preventDefault()}
        onContextMenu={(event) => { if ((event.target as Element).closest(".pool-bubble") !== null) event.preventDefault() }}
        onClickCapture={(event) => { if (motion.suppressClick.current && event.detail !== 0) { event.preventDefault(); event.stopPropagation(); motion.suppressClick.current = false } }}>
        {layout.circles.map(({ index: itemIndex, x, y, r }, index) => {
          const { assessment, hit } = items[itemIndex]!
          const { pool, verdict } = assessment
          const position = motion.position(pool.address, { x, y, r })
          const readout = details.get(pool.address)!
          const signal = hit?.signals.toSorted((a, b) => (b.ratio ?? 1) - (a.ratio ?? 1))[0]?.kind
          const ring = hit === undefined ? undefined : signalRing(hit.signals)
          const signals = hit?.signals.map(({ kind, ratio }) => `${tell(SIGNAL_LABELS[kind])}${ratio === null ? "" : ` ${ratio.toFixed(1)}×`}`).join(" · ")
          const symbol = pool.base.symbol
          const nameSize = Math.min(22, r * .36)
          const split = symbol.length * nameSize * .76 > r * 1.65
          const midpoint = Math.ceil(symbol.length / 2)
          const symbolLines = split ? [symbol.slice(0, midpoint), symbol.slice(midpoint)] : [symbol]
          const valueSize = Math.min(28, r * .46)
          const captionSize = Math.min(14, r * .23)
          const proSize = Math.min(11, r * .19)
          const stackHeight = nameSize * 1.05 * symbolLines.length + valueSize * 1.05 + captionSize * 1.05
            + (pool.kind === "dlmm_pro" ? proSize * 1.1 + 4 : 0) + (!hasPulse ? captionSize * 1.1 : 0)
            + (hasPulse && (hit?.signals.length ?? 0) > 1 ? 6 : 0) + 4
          const longestLine = Math.max(...symbolLines.map((line) => line.length))
          const fit = Math.min(1, r * 1.55 / stackHeight, r * 1.55 / Math.max(1, longestLine * nameSize * .76))
          return (
            <button key={pool.address} type="button" className={`pool-bubble ${VERDICTS[verdict].tone}`}
              data-label={r >= 32 ? "full" : r >= 19 ? "short" : "icon"}
              data-index={index}
              data-address={pool.address}
              data-pro={pool.kind === "dlmm_pro" ? "" : undefined}
              data-verdict={verdict}
              data-signal={signal}
              data-multi-signal={ring === undefined ? undefined : ""}
              data-featured={index < 3 && r >= 44}
              style={{
                width: r * 2, height: r * 2, left: position.x - r, top: position.y - r,
                "--symbol-size": `${nameSize * fit}px`,
                "--value-size": `${valueSize * fit}px`,
                "--caption-size": `${captionSize * fit}px`,
                "--pro-size": `${proSize * fit}px`,
                "--float-delay": `${-index * .37}s`, "--float-duration": `${3.8 + (index % 5) * .31}s`,
                ...(ring === undefined ? {} : { "--signal-ring": ring })
              } as CSSProperties}
              aria-current={selected === pool.address || selected === pool.base.address}
              aria-label={`${pool.name}, ${pool.kind === "dlmm_pro" ? "DLMM Pro, " : ""}${readout.detail}, ${signals || verdictLabel(verdict)}`}
              title={`${pool.name} · ${readout.detail} · ${signals || verdictLabel(verdict)}`}
              onClick={() => onSelect(assessment)}>
              <span className="bubble-art" aria-hidden="true"><TokenIcon key={pool.base.icon} token={pool.base} /></span>
              <span className="bubble-text">
                <strong>{symbolLines.map((line, i) => <span key={i}>{line}</span>)}</strong>
                {pool.kind === "dlmm_pro" ? <span className="pro-badge">Pro</span> : null}
                <b>{readout.value}</b>
                <small>{readout.caption}{readout.extra > 0 ? ` +${readout.extra}` : ""}</small>
                {!hasPulse ? <span className="bubble-verdict">{verdictLabel(verdict)}</span> : null}
                {hasPulse && (hit?.signals.length ?? 0) > 1 ? (
                  <span className="bubble-signals" aria-hidden="true">
                    {hit!.signals.map(({ kind }) => <i key={kind} title={tell(SIGNAL_LABELS[kind])} style={{ background: SIGNAL_COLORS[kind] }} />)}
                  </span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>
      </div>
    </section>
  )
}
