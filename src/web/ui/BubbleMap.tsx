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

const VIEWS = ["list", "bubbles"] as const
export const usePoolView = (page: string) => useSavedChoice(`${page}View`, VIEWS, "list")

export const ViewControl = ({ view, onChange }: { view: typeof VIEWS[number]; onChange: (view: typeof VIEWS[number]) => void }) => (
  <div className="view-switch" role="group" aria-label={say("Tampilan", "View")}>
    {VIEWS.map((option) => (
      <button key={option} type="button" aria-label={option === "list" ? say("Daftar", "List") : say("Peta bubble", "Bubble map")} title={option === "list" ? say("Daftar", "List") : say("Peta bubble", "Bubble map")} aria-pressed={view === option} onClick={() => onChange(option)}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          {option === "list"
            ? <><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3" cy="6" r="1" /><circle cx="3" cy="12" r="1" /><circle cx="3" cy="18" r="1" /></>
            : <><circle cx="9" cy="10" r="6" /><circle cx="18" cy="5" r="3" /><circle cx="18" cy="17" r="4" /><circle cx="6" cy="20" r="2" /></>}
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

interface Circle {
  readonly item: BubbleItem
  readonly x: number
  readonly y: number
  readonly r: number
}

/** Susun lingkaran dari yang terbesar, dengan jarak kecil di antara tepinya. */
const pack = (items: ReadonlyArray<BubbleItem>, weights: ReadonlyArray<number>, width: number, heightLimit = Infinity, scale = 1, minScale = 1) => {
  const fitted = Number.isFinite(heightLimit)
  const radiusLimit = Math.min(fitted ? 112 : 110, width * (fitted ? .29 : .24), Math.max(20, (heightLimit - 12) / 2))
  const minRadius = Math.min(fitted ? 36 : 43, radiusLimit * .8) * minScale
  const maxRadius = minRadius + (radiusLimit - minRadius) * scale
  const ranked = items.map((item, i) => {
    const ratio = weights[i] ?? .5
    return { item, r: minRadius + (maxRadius - minRadius) * Math.pow(ratio, 1.3) }
  }).toSorted((a, b) => b.r - a.r)
  const circles: Array<Circle> = []
  const gap = Math.max(2, 3 * scale)
  // Susun per baris untuk daftar besar agar Screening dan Radar tetap ringan.
  if (fitted || items.length > 12) {
    let row: Array<{ item: BubbleItem; r: number }> = []
    let rowWidth = 0
    let y = 6
    const flush = () => {
      if (row.length === 0) return
      const radius = Math.max(...row.map((entry) => entry.r))
      let x = (width - rowWidth) / 2
      for (const entry of row) {
        circles.push({ ...entry, x: x + entry.r, y: y + radius })
        x += entry.r * 2 + gap
      }
      y += radius * 2 + gap
      row = []
      rowWidth = 0
    }
    for (const entry of ranked) {
      if (row.length > 0 && rowWidth + gap + entry.r * 2 > width) flush()
      rowWidth += (row.length === 0 ? 0 : gap) + entry.r * 2
      row.push(entry)
    }
    flush()
    return { circles, height: Math.max(12, y - gap + 6) }
  }
  for (const { item, r } of ranked) {
    let x = 0
    let y = 0
    if (circles.length > 0) {
      let best = Infinity
      for (const neighbor of circles) {
        const distance = neighbor.r + r + gap
        for (let step = 0; step < 48; step++) {
          const angle = step * Math.PI / 24
          const cx = neighbor.x + Math.cos(angle) * distance
          const cy = neighbor.y + Math.sin(angle) * distance
          if (Math.abs(cx) + r > width / 2) continue
          const cost = cx * cx + cy * cy
          if (cost >= best) continue
          if (circles.some((c) => (c.x - cx) ** 2 + (c.y - cy) ** 2 < (c.r + r + gap - .01) ** 2)) continue
          best = cost
          x = cx
          y = cy
        }
      }
      if (!Number.isFinite(best)) {
        x = 0
        y = Math.max(...circles.map((c) => c.y + c.r)) + r + gap
      }
    }
    circles.push({ item, x, y, r })
  }
  const top = Math.min(0, ...circles.map((c) => c.y - c.r))
  const bottom = Math.max(0, ...circles.map((c) => c.y + c.r))
  return { circles: circles.map((c) => ({ ...c, x: c.x + width / 2, y: c.y - top + 6 })), height: bottom - top + 12 }
}

const useBubbleMotion = (layout: ReturnType<typeof pack>, width: number, container: RefObject<HTMLDivElement | null>) => {
  const drag = useRef<{ pointer: number; index: number; startX: number; startY: number; moved: boolean; node: HTMLButtonElement } | null>(null)
  const suppressClick = useRef(false)

  // Hanya bubble yang ditarik diperbarui. Saat diam tidak ada timer atau simulasi.
  const down = (event: PointerEvent<HTMLDivElement>) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(".pool-bubble")
    if (button === null || event.button !== 0) return
    suppressClick.current = false
    button.dataset.dragging = "true"
    drag.current = { pointer: event.pointerId, index: Number(button.dataset.index), startX: event.clientX, startY: event.clientY, moved: false, node: button }
    button.style.transition = "none"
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
    const x = Math.max(circle.r, Math.min(width - circle.r, circle.x + dx))
    const y = Math.max(circle.r, Math.min(layout.height - circle.r, circle.y + dy))
    d.node.style.zIndex = "3"
    d.node.style.transform = `translate(${x - circle.x}px, ${y - circle.y}px)`
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (d === null || d.pointer !== event.pointerId) return
    suppressClick.current = d.moved
    d.node.style.transition = "transform 180ms ease-out"
    d.node.style.transform = ""
    d.node.style.zIndex = ""
    delete d.node.dataset.dragging
    drag.current = null
  }
  return { down, move, up, suppressClick }
}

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
  const layout = useMemo(() => {
    const weights = measured.values.map(({ weight }) => weight)
    let result = pack(items, weights, width, maxHeight)
    if (maxHeight === undefined || result.height <= maxHeight) return result
    let low = .1
    let high = 1
    for (let step = 0; step < 8; step++) {
      const scale = (low + high) / 2
      const candidate = pack(items, weights, width, maxHeight, scale)
      if (candidate.height <= maxHeight) {
        result = candidate
        low = scale
      } else {
        high = scale
      }
    }
    if (result.height <= maxHeight) return result
    result = pack(items, weights, width, maxHeight, .01, .1)
    low = .1
    high = 1
    for (let step = 0; step < 8; step++) {
      const size = (low + high) / 2
      const candidate = pack(items, weights, width, maxHeight, .01, size)
      if (candidate.height <= maxHeight) {
        result = candidate
        low = size
      } else {
        high = size
      }
    }
    return result
  }, [items, measured, width, maxHeight])
  const details = useMemo(() => new Map(items.map(({ assessment }, i) => [assessment.pool.address, measured.values[i]!])), [items, measured])
  const motion = useBubbleMotion(layout, width, container)
  return (
    <section className="bubble-panel" aria-label={say("Peta bubble pool", "Pool bubble map")}>
      <div className="bubble-cloud" ref={container} style={{ height: layout.height }}
        onPointerDown={motion.down} onPointerMove={motion.move} onPointerUp={motion.up} onPointerCancel={motion.up}
        onClickCapture={(event) => { if (motion.suppressClick.current) { event.preventDefault(); event.stopPropagation(); motion.suppressClick.current = false } }}>
        {layout.circles.map(({ item: { assessment, hit }, x, y, r }, index) => {
          const { pool, verdict } = assessment
          const readout = details.get(pool.address)!
          const signal = hit?.signals.toSorted((a, b) => (b.ratio ?? 1) - (a.ratio ?? 1))[0]?.kind
          const ring = hit === undefined ? undefined : signalRing(hit.signals)
          const signals = hit?.signals.map(({ kind, ratio }) => `${tell(SIGNAL_LABELS[kind])}${ratio === null ? "" : ` ${ratio.toFixed(1)}×`}`).join(" · ")
          return (
            <button key={pool.address} type="button" className={`pool-bubble ${VERDICTS[verdict].tone}`}
              data-label={r >= 32 ? "full" : r >= 19 ? "short" : "icon"}
              data-index={index}
              data-verdict={verdict}
              data-signal={signal}
              data-multi-signal={ring === undefined ? undefined : ""}
              data-featured={index < 3 && r >= 44}
              style={{ width: r * 2, height: r * 2, left: x - r, top: y - r, "--float-delay": `${-index * .37}s`, "--float-duration": `${3.8 + (index % 5) * .31}s`, ...(ring === undefined ? {} : { "--signal-ring": ring }), } as CSSProperties}
              aria-current={selected === pool.address || selected === pool.base.address}
              aria-label={`${pool.name}, ${readout.detail}, ${signals || verdictLabel(verdict)}`}
              title={`${pool.name} · ${readout.detail} · ${signals || verdictLabel(verdict)}`}
              onClick={() => onSelect(assessment)}>
              <span className="bubble-art" aria-hidden="true"><TokenIcon key={pool.base.icon} token={pool.base} /></span>
              <span className="bubble-text">
                <strong>{pool.base.symbol}</strong>
                <b>{readout.value}</b>
                <small>{readout.caption}{readout.extra > 0 ? ` +${readout.extra}` : ""}</small>
                {hasPulse && (hit?.signals.length ?? 0) > 1 ? (
                  <span className="bubble-signals" aria-hidden="true">
                    {hit!.signals.map(({ kind }) => <i key={kind} title={tell(SIGNAL_LABELS[kind])} style={{ background: SIGNAL_COLORS[kind] }} />)}
                  </span>
                ) : null}
              </span>
              {!hasPulse ? <span className="bubble-verdict">{verdictLabel(verdict)}</span> : null}
            </button>
          )
        })}
      </div>
    </section>
  )
}
