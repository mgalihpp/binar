import { CandlestickSeries, ColorType, createChart, HistogramSeries, type IChartApi, type IPriceScaleApi, type ISeriesApi, LineSeries, LineStyle, TickMarkType, type Time, type UTCTimestamp } from "lightweight-charts"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { type Candle, joinCandles, orientCandle, type PoolCandles, repairCandles, scaleCandle, tweenCandle } from "../../domain/Chart.ts"
import { BOLLINGER, bollinger, type BollingerPoint, STOCHASTIC, stochastic, type StochasticPoint, SUPERTREND, supertrend, type SupertrendPoint, type SupertrendTrend } from "../../domain/Indicators.ts"
import { isCommonQuote, type Pool, SOL_MINT, type Timeframe, TIMEFRAMES } from "../../domain/Pool.ts"
import { price, signedPercent, timeframeLabel, usd } from "../../report/format.ts"
import { currentLanguage, say, tell } from "../../report/language.ts"
import { BandFill, type BandFillPoint } from "./BandFill.ts"
import { useHold, useLiveCandles, useRemote, useSavedChoice } from "./data.ts"
import { Choice, Menu } from "./Menu.tsx"
import { Bone, Icon } from "./parts.tsx"

const FIRST_VISIBLE = 60
/** 1m memakai lebih banyak candle supaya jendela awalnya mirip 5m. */
const FIRST_VISIBLE_1M = 300
const MIN_VISIBLE = 10
const ZOOM_STEP = 1.5
const CANDLE_ANIM_MS = 280
/** Jarak candle terakhir dari sumbu harga, dalam satuan candle. Cukup longgar supaya tidak menempel ke kanan. */
const RIGHT_OFFSET = 4

const DATE = { day: "numeric", month: "short" } as const
const CLOCK = { hour: "2-digit", minute: "2-digit" } as const
const formatTime = (time: number, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(currentLanguage() === "id" ? "id-ID" : "en-GB", options).format(time)

const TICKS: Record<TickMarkType, Intl.DateTimeFormatOptions> = {
  [TickMarkType.Year]: { year: "numeric" },
  [TickMarkType.Month]: { month: "short" },
  [TickMarkType.DayOfMonth]: DATE,
  [TickMarkType.Time]: CLOCK,
  [TickMarkType.TimeWithSeconds]: CLOCK
}

/** Pustaka chart memakai detik; waktunya selalu angka karena datanya dikirim sebagai angka. */
const toChartTime = (ms: number) => (ms / 1000) as UTCTimestamp
const toMs = (time: Time): number => Number(time) * 1000

/** Nilai yang digambar chart. `digits` adalah banyaknya angka penting yang ditulis formatnya. */
const MEASURES = {
  marketCap: { label: () => "Market cap", format: usd, digits: 3 },
  price: { label: () => say("Harga", "Price"), format: price, digits: 5 }
} as const
type Measure = keyof typeof MEASURES
const MEASURE_KEYS = Object.keys(MEASURES) as ReadonlyArray<Measure>

/** Riwayat harga USD hanya diketahui untuk SOL dan stablecoin, jadi pool dengan quote lain hanya punya harga. */
const measuresOf = ({ base, quote }: Pool): ReadonlyArray<Measure> =>
  isCommonQuote(quote.address) && base.priceUsd > 0 && base.marketCap > 0 ? MEASURE_KEYS : ["price"]

/** Null bila harga SOL di masa lalu tidak terbaca. */
const toMeasure = ({ candles, solUsd }: PoolCandles, pool: Pool, measure: Measure): ReadonlyArray<Candle> | null => {
  const prices = candles.map((candle) => orientCandle(candle, pool.baseIsX))
  if (measure === "price") return prices
  const supply = pool.base.marketCap / pool.base.priceUsd
  if (pool.quote.address !== SOL_MINT) return prices.map((candle) => scaleCandle(candle, supply * pool.quote.priceUsd))
  return solUsd === null ? null : prices.map((candle, i) => scaleCandle(candle, supply * (solUsd[i] ?? solUsd.at(-1) ?? pool.quote.priceUsd)))
}

const SWITCH = ["on", "off"] as const
type Switch = (typeof SWITCH)[number]

const INDICATORS = {
  bands: { name: () => "Bollinger Bands", settings: `${BOLLINGER.length}, ${BOLLINGER.deviations}` },
  trend: { name: () => "Supertrend", settings: `${SUPERTREND.length}, ${SUPERTREND.multiplier}` },
  momentum: { name: () => say("Stokastik", "Stochastic"), settings: `${STOCHASTIC.length}, ${STOCHASTIC.smoothK}, ${STOCHASTIC.smoothD}` }
} as const
type IndicatorKey = keyof typeof INDICATORS
const INDICATOR_KEYS = Object.keys(INDICATORS) as ReadonlyArray<IndicatorKey>

/** Null bila indikatornya dimatikan. */
interface Indicators {
  readonly bands: ReadonlyArray<BollingerPoint> | null
  readonly trend: ReadonlyArray<SupertrendPoint> | null
  readonly momentum: ReadonlyArray<StochasticPoint> | null
}

const BAND_LINES = ["upper", "middle", "lower"] as const
const STOCHASTIC_LIMITS = { upper: 80, lower: 20 } as const

const trendSegments = (points: ReadonlyArray<SupertrendPoint>): ReadonlyArray<{ readonly trend: SupertrendTrend; readonly points: SupertrendPoint[] }> => {
  const segments: Array<{ trend: SupertrendTrend; points: SupertrendPoint[] }> = []
  for (const point of points) {
    const last = segments.at(-1)
    if (last === undefined || last.trend !== point.trend) segments.push({ trend: point.trend, points: [point] })
    else last.points.push(point)
  }
  return segments
}

interface Handles {
  readonly chart: IChartApi
  readonly prices: ISeriesApi<"Candlestick">
  readonly volumes: ISeriesApi<"Histogram">
  readonly bands: Readonly<Record<(typeof BAND_LINES)[number], ISeriesApi<"Line">>>
  readonly bandFill: BandFill
  readonly trendLines: Array<ISeriesApi<"Line">>
  readonly trendUpFill: BandFill
  readonly trendDownFill: BandFill
  readonly stochasticFill: BandFill
  readonly k: ISeriesApi<"Line">
  readonly d: ISeriesApi<"Line">
  readonly good: string
  readonly bad: string
}

const draw = (box: HTMLElement): Handles => {
  const style = getComputedStyle(box)
  const color = (name: string) => style.getPropertyValue(name).trim()
  const [good, bad, line] = [color("--good"), color("--bad"), color("--separator")]
  const chart = createChart(box, {
    autoSize: true,
    layout: { background: { type: ColorType.Solid, color: color("--surface-1") }, textColor: color("--text-2"), fontFamily: style.fontFamily, fontSize: 11, panes: { enableResize: false, separatorColor: line } },
    grid: { vertLines: { visible: false }, horzLines: { color: color("--surface-2") } },
    rightPriceScale: { borderVisible: false, minimumWidth: 72, scaleMargins: { top: 0.24, bottom: 0.2 } },
    timeScale: {
      borderColor: line,
      minimumHeight: 28,
      timeVisible: true,
      maxBarSpacing: 32,
      rightOffset: RIGHT_OFFSET,
      shiftVisibleRangeOnNewBar: true,
      lockVisibleTimeRangeOnResize: true,
      tickMarkFormatter: (time: Time, type: TickMarkType) => formatTime(toMs(time), TICKS[type])
    },
    localization: { timeFormatter: (time: Time) => formatTime(toMs(time), { ...DATE, ...CLOCK }) },
    // Geser naik turun tetap menggulir halaman; yang ditangkap chart hanya geser ke samping dan cubit.
    handleScroll: { vertTouchDrag: false }
  })
  const prices = chart.addSeries(CandlestickSeries, { upColor: good, downColor: bad, wickUpColor: good, wickDownColor: bad, borderVisible: false })
  const volumes = chart.addSeries(HistogramSeries, { priceScaleId: "volume", priceLineVisible: false, lastValueVisible: false, priceFormat: { type: "custom", minMove: 1, formatter: usd } })
  volumes.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } })

  const addLine = (name: string, pane: number) =>
    chart.addSeries(LineSeries, { color: color(name), lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, pane)
  const bands = { upper: addLine("--bad", 0), middle: addLine("--primary", 0), lower: addLine("--good", 0) }
  // lightweight-charts menyambung garis melewati titik kosong, jadi tiap tren dapat garisnya sendiri.
  const trendLines: Array<ISeriesApi<"Line">> = []
  const [k, d] = [addLine("--primary", 1), addLine("--warn", 1)]
  // Skalanya tetap 0 sampai 100, supaya batas 20 dan 80 selalu di tempat yang sama.
  for (const series of [k, d]) series.applyOptions({ lastValueVisible: true })
  k.applyOptions({ priceFormat: { type: "custom", minMove: 1, formatter: (value: number) => value.toFixed(0) }, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) })
  d.applyOptions({ priceFormat: { type: "custom", minMove: 1, formatter: (value: number) => value.toFixed(0) } })
  k.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.08 } })
  const bandFill = new BandFill(`${color("--primary")}14`)
  const trendUpFill = new BandFill(`${good}1f`)
  const trendDownFill = new BandFill(`${bad}1f`)
  const stochasticFill = new BandFill(`${color("--primary")}14`)
  bands.middle.attachPrimitive(bandFill)
  prices.attachPrimitive(trendUpFill)
  prices.attachPrimitive(trendDownFill)
  k.attachPrimitive(stochasticFill)
  for (const limit of Object.values(STOCHASTIC_LIMITS)) k.createPriceLine({ price: limit, color: color("--text-2"), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false })
  const [main, lower] = chart.panes()
  main?.setStretchFactor(3)
  lower?.setStretchFactor(1)
  return { chart, prices, volumes, bands, bandFill, trendLines, trendUpFill, trendDownFill, stochasticFill, k, d, good, bad }
}

interface CandleCanvasProps {
  readonly candles: ReadonlyArray<Candle>
  readonly follow: boolean
  readonly indicators: Indicators
  readonly label: string
  readonly measure: Measure
  readonly onFollowChange: (follow: boolean) => void
  readonly onPick: (openedAt: number | null) => void
  readonly onReady: (chart: IChartApi | null) => void
  readonly timeframe: Timeframe
}

const visibleBars = (timeframe: Timeframe): number => timeframe === "1m" ? FIRST_VISIBLE_1M : FIRST_VISIBLE

/** Geser rentang lama supaya candle yang sama tetap di tempatnya setelah riwayat dipotong atau ditambah di depan. */
const shiftedRange = (previous: ReadonlyArray<Candle>, next: ReadonlyArray<Candle>, range: { readonly from: number; readonly to: number }) => {
  const oldFirst = previous[0]?.openedAt
  const newFirst = next[0]?.openedAt
  if (oldFirst === undefined || newFirst === undefined || oldFirst === newFirst) return range
  const oldInNew = next.findIndex((candle) => candle.openedAt === oldFirst)
  if (oldInNew >= 0) return { from: range.from + oldInNew, to: range.to + oldInNew }
  const newInOld = previous.findIndex((candle) => candle.openedAt === newFirst)
  return newInOld >= 0 ? { from: range.from - newInOld, to: range.to - newInOld } : range
}

const priceBar = ({ close, high, low, open, openedAt }: Candle) => ({ time: toChartTime(openedAt), open, high, low, close })
const volumeBar = ({ close, open, openedAt, volumeUsd }: Candle, good: string, bad: string) => ({
  time: toChartTime(openedAt),
  value: volumeUsd,
  color: `${close >= open ? good : bad}99`
})
const easeOut = (t: number): number => 1 - (1 - t) ** 3
const prefersReducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches

/** Saat sumbu harga diubah manual, geser rentangnya supaya harga terbaru tetap masuk tanpa mengubah besar rentangnya. */
const followPrice = (scale: IPriceScaleApi, candle: Candle) => {
  if (scale.options().autoScale) return
  const range = scale.getVisibleRange()
  if (range === null) return
  const span = range.to - range.from
  if (!(span > 0)) return
  const margin = span * 0.08
  const upper = range.to - margin
  const lower = range.from + margin
  const shift = candle.close > upper ? candle.close - upper : candle.close < lower ? candle.close - lower : 0
  if (shift !== 0) scale.setVisibleRange({ from: range.from + shift, to: range.to + shift })
}

const CandleCanvas = ({ candles, follow, indicators, label, measure, onFollowChange, onPick, onReady, timeframe }: CandleCanvasProps) => {
  const box = useRef<HTMLDivElement>(null)
  const handles = useRef<Handles>(null)
  const isPlaced = useRef(false)
  const followRef = useRef(follow)
  const drawn = useRef<ReadonlyArray<Candle>>([])
  const drawnMeasure = useRef(measure)
  const shownLast = useRef<Candle | null>(null)
  const formatKey = useRef("")
  const frame = useRef(0)
  const momentumVisible = useRef<boolean | null>(null)
  followRef.current = follow

  useEffect(() => {
    if (box.current === null) return
    const drawnChart = draw(box.current)
    handles.current = drawnChart
    isPlaced.current = false
    drawn.current = []
    drawnMeasure.current = measure
    shownLast.current = null
    formatKey.current = ""
    momentumVisible.current = null
    drawnChart.chart.subscribeCrosshairMove(({ time }) => onPick(time === undefined ? null : toMs(time)))
    const canvas = box.current
    let settleFrame = 0
    const pan = { x: 0, active: false, priceScale: false }
    const onPriceScale = (clientX: number) => clientX >= canvas.getBoundingClientRect().right - drawnChart.prices.priceScale().width()
    const settlePrice = () => {
      if (!followRef.current) return
      const last = drawn.current.at(-1)
      if (last !== undefined) followPrice(drawnChart.prices.priceScale(), last)
    }
    const stopFollow = () => {
      if (followRef.current) onFollowChange(false)
    }
    const onPointerDown = (event: PointerEvent) => {
      pan.x = event.clientX
      pan.active = true
      pan.priceScale = onPriceScale(event.clientX)
    }
    const onPointerMove = (event: PointerEvent) => {
      if (!pan.active || pan.priceScale || Math.abs(event.clientX - pan.x) < 6) return
      pan.active = false
      stopFollow()
    }
    const onPointerUp = () => {
      const scaled = pan.priceScale
      pan.active = false
      pan.priceScale = false
      if (scaled) settlePrice()
    }
    const onWheel = (event: WheelEvent) => {
      if (onPriceScale(event.clientX)) {
        cancelAnimationFrame(settleFrame)
        settleFrame = requestAnimationFrame(settlePrice)
        return
      }
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) stopFollow()
    }
    canvas.addEventListener("pointerdown", onPointerDown)
    canvas.addEventListener("pointermove", onPointerMove)
    canvas.addEventListener("pointerup", onPointerUp)
    canvas.addEventListener("pointercancel", onPointerUp)
    canvas.addEventListener("wheel", onWheel, { passive: true })
    onReady(drawnChart.chart)
    return () => {
      cancelAnimationFrame(frame.current)
      cancelAnimationFrame(settleFrame)
      canvas.removeEventListener("pointerdown", onPointerDown)
      canvas.removeEventListener("pointermove", onPointerMove)
      canvas.removeEventListener("pointerup", onPointerUp)
      canvas.removeEventListener("pointercancel", onPointerUp)
      canvas.removeEventListener("wheel", onWheel)
      onReady(null)
      handles.current = null
      drawnChart.chart.remove()
    }
  }, [onFollowChange, onPick, onReady])

  useEffect(() => {
    const last = candles.at(-1)
    if (handles.current === null || last === undefined) return
    const { bad, chart, good, prices, volumes } = handles.current
    const { digits, format } = MEASURES[measure]
    // Ketelitian mengikuti besar nilainya, karena harga token bisa sekecil 0.0000001.
    const minMove = 10 ** (Math.floor(Math.log10(last.close)) - digits + 1)
    const nextFormat = `${measure}:${minMove}`
    // Format yang diganti tiap tick membuat lebar sumbu harga berubah, lalu seluruh chart bergeser.
    if (formatKey.current !== nextFormat) {
      formatKey.current = nextFormat
      // Garis nol di sumbu bisa meleset sedikit karena pembulatan, jadi yang di bawah minMove tidak ditulis.
      prices.applyOptions({ priceFormat: { type: "custom", minMove, formatter: (value: number) => (value >= minMove ? format(value) : "") } })
      prices.priceScale().applyOptions({ minimumWidth: measure === "price" ? 96 : 72 })
    }

    const paintLast = (candle: Candle) => {
      prices.update(priceBar(candle))
      volumes.update(volumeBar(candle, good, bad))
      shownLast.current = candle
    }
    const paintAll = (next: ReadonlyArray<Candle>) => {
      prices.setData(next.map(priceBar))
      volumes.setData(next.map((candle) => volumeBar(candle, good, bad)))
      shownLast.current = next.at(-1) ?? null
    }
    const showLatest = (keepWidth: boolean) => {
      const range = chart.timeScale().getVisibleLogicalRange()
      const width = keepWidth && range !== null ? range.to - range.from : visibleBars(timeframe)
      const to = candles.length - 1 + RIGHT_OFFSET
      chart.timeScale().setVisibleLogicalRange({ from: to - width, to })
    }
    const animateLast = (from: Candle, to: Candle) => {
      cancelAnimationFrame(frame.current)
      if (prefersReducedMotion() || (from.close === to.close && from.high === to.high && from.low === to.low && from.volumeUsd === to.volumeUsd)) {
        paintLast(to)
        return
      }
      const started = performance.now()
      const tick = (now: number) => {
        const t = easeOut(Math.min(1, (now - started) / CANDLE_ANIM_MS))
        paintLast(tweenCandle(from, to, t))
        if (t < 1) frame.current = requestAnimationFrame(tick)
      }
      frame.current = requestAnimationFrame(tick)
    }

    const previous = drawn.current
    const previousLast = previous.at(-1)
    const replaced = previous.length === 0
      || drawnMeasure.current !== measure
      || previous[0]?.openedAt !== candles[0]?.openedAt
      || candles.length < previous.length
      || candles.length > previous.length + 1
      || (previousLast !== undefined && last.openedAt < previousLast.openedAt)

    cancelAnimationFrame(frame.current)
    const range = chart.timeScale().getVisibleLogicalRange()
    if (replaced) {
      paintAll(candles)
    } else if (previousLast !== undefined && last.openedAt === previousLast.openedAt) {
      animateLast(shownLast.current ?? previousLast, last)
    } else if (previousLast !== undefined) {
      paintLast(previousLast)
      const born = { ...last, high: last.open, low: last.open, close: last.open, volumeUsd: 0 }
      prices.update(priceBar(born))
      volumes.update(volumeBar(born, good, bad))
      shownLast.current = born
      animateLast(born, last)
    }
    drawn.current = candles
    drawnMeasure.current = measure
    chart.timeScale().applyOptions({ shiftVisibleRangeOnNewBar: follow })
    if (follow) followPrice(prices.priceScale(), last)

    if (!isPlaced.current) {
      isPlaced.current = true
      showLatest(false)
    } else if (follow && (replaced || candles.length > previous.length)) {
      showLatest(true)
    } else if (replaced && range !== null) {
      chart.timeScale().setVisibleLogicalRange(shiftedRange(previous, candles, range))
    }
  }, [candles, follow, measure, timeframe])

  useEffect(() => {
    if (!follow || handles.current === null || !isPlaced.current) return
    const timeScale = handles.current.chart.timeScale()
    const range = timeScale.getVisibleLogicalRange()
    const count = drawn.current.length
    const width = range === null ? visibleBars(timeframe) : range.to - range.from
    const to = count - 1 + RIGHT_OFFSET
    timeScale.applyOptions({ shiftVisibleRangeOnNewBar: true })
    timeScale.setVisibleLogicalRange({ from: to - width, to })
  }, [follow, timeframe])

  useEffect(() => {
    if (handles.current === null) return
    const { bandFill, bands, chart, d, good, bad, k, stochasticFill, trendDownFill, trendLines, trendUpFill } = handles.current
    for (const line of BAND_LINES) bands[line].setData((indicators.bands ?? []).map((point) => ({ time: toChartTime(point.openedAt), value: point[line] })))
    bandFill.setData((indicators.bands ?? []).map(({ lower, openedAt, upper }) => ({ time: toChartTime(openedAt), upper, lower })))
    const segments = trendSegments(indicators.trend ?? [])
    while (trendLines.length > segments.length) {
      const extra = trendLines.pop()
      if (extra !== undefined) chart.removeSeries(extra)
    }
    while (trendLines.length < segments.length) {
      trendLines.push(chart.addSeries(LineSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }))
    }
    const bodies = new Map(candles.map((candle) => [candle.openedAt, (candle.open + candle.close) / 2]))
    const upBands: BandFillPoint[][] = []
    const downBands: BandFillPoint[][] = []
    segments.forEach((segment, i) => {
      const line = trendLines[i]
      if (line === undefined) return
      line.applyOptions({ color: segment.trend === "up" ? good : bad, lastValueVisible: i === segments.length - 1 })
      line.setData(segment.points.map(({ openedAt, value }) => ({ time: toChartTime(openedAt), value })))
      const band = segment.points.flatMap(({ openedAt, value }) => {
        const body = bodies.get(openedAt)
        if (body === undefined) return []
        return [{ time: toChartTime(openedAt), upper: Math.max(body, value), lower: Math.min(body, value) }]
      })
      if (segment.trend === "up") upBands.push(band)
      else downBands.push(band)
    })
    trendUpFill.setBands(upBands)
    trendDownFill.setBands(downBands)
    const momentum = indicators.momentum ?? []
    stochasticFill.setData(momentum.map(({ openedAt }) => ({ time: toChartTime(openedAt), ...STOCHASTIC_LIMITS })))
    k.setData(momentum.map((point) => ({ time: toChartTime(point.openedAt), value: point.k })))
    d.setData(momentum.flatMap((point) => (point.d === null ? [] : [{ time: toChartTime(point.openedAt), value: point.d }])))
    const showMomentum = indicators.momentum !== null
    if (momentumVisible.current !== showMomentum) {
      momentumVisible.current = showMomentum
      chart.panes()[1]?.setVisible(showMomentum)
    }
  }, [candles, indicators])

  return <div ref={box} className="canvas" role="img" aria-label={label} />
}

interface LegendProps {
  readonly candle: Candle
  readonly indicators: Indicators
  readonly isLive: boolean
  readonly measure: Measure
  readonly pool: Pool
  readonly timeframe: Timeframe
}

/** Angka candle yang ditunjuk, ditulis di atas chart seperti di TradingView. */
const Legend = ({ candle, indicators, isLive, measure, pool, timeframe }: LegendProps) => {
  const { format } = MEASURES[measure]
  const band = indicators.bands?.find(({ openedAt }) => openedAt === candle.openedAt)
  const trend = indicators.trend?.find(({ openedAt }) => openedAt === candle.openedAt)
  const momentum = indicators.momentum?.find(({ openedAt }) => openedAt === candle.openedAt)
  const change = (candle.close / candle.open - 1) * 100
  const tone = change < 0 ? "bad" : "good"
  return (
    <figcaption>
      <div className="legend-main">
        <p><b>{pool.name} · {timeframe}</b>{isLive ? <span className="live-mark"><i />Live</span> : null}</p>
        <p>
          {([["O", candle.open], ["H", candle.high], ["L", candle.low], ["C", candle.close]] as const).map(([name, value]) => <span key={name}>{name}<span className={tone}>{format(value)}</span></span>)}
          <span className={tone}>{signedPercent(change)}</span>
        </p>
        <p><span>Vol</span><span className={tone}>{usd(candle.volumeUsd)}</span></p>
        {indicators.bands === null ? null : (
          <p>
            <span>BB {INDICATORS.bands.settings}</span>
            {band === undefined ? null : <><span className="middle-value">{format(band.middle)}</span><span className="bad">{format(band.upper)}</span><span className="good">{format(Math.max(0, band.lower))}</span></>}
          </p>
        )}
        {indicators.trend === null ? null : (
          <p>
            <span>ST {INDICATORS.trend.settings}</span>
            {trend === undefined ? null : <span className={trend.trend === "up" ? "good" : "bad"}>{format(trend.value)}</span>}
          </p>
        )}
      </div>
      {indicators.momentum === null ? null : (
        <p className="legend-lower">
          <span>Stoch {INDICATORS.momentum.settings}</span>
          <span className="k-value">{momentum?.k.toFixed(0)}</span><span className="d-value">{momentum?.d?.toFixed(0)}</span>
        </p>
      )}
    </figcaption>
  )
}

const Frame = ({ children, toolbar }: { children: ReactNode; toolbar: ReactNode }) => (
  <section className="card chart-card">
    <h2 className="visually-hidden">Chart</h2>
    <figure className="chart">
      <div className="chart-bar">{toolbar}</div>
      {children}
    </figure>
  </section>
)

export const PoolChartSkeleton = () => (
  <Frame toolbar={<span className="menu-trigger" aria-hidden="true"><Bone>30m Market cap</Bone></span>}>
    <div className="canvas bone" />
  </Frame>
)

interface PlotProps {
  readonly candles: ReadonlyArray<Candle>
  readonly indicators: Indicators
  readonly follow: boolean
  readonly isLive: boolean
  readonly measure: Measure
  readonly onFollowChange: (follow: boolean) => void
  readonly onReady: (chart: IChartApi | null) => void
  readonly pool: Pool
  readonly timeframe: Timeframe
}

/** Candle yang ditunjuk kursor hanya milik legenda dan kanvasnya; toolbar tidak dirender ulang tiap gerakan kursor. */
const Plot = ({ candles, follow, indicators, isLive, measure, onFollowChange, onReady, pool, timeframe }: PlotProps) => {
  const [pickedAt, setPickedAt] = useState<number | null>(null)
  const shown = candles.find(({ openedAt }) => openedAt === pickedAt) ?? candles.at(-1)
  if (shown === undefined) return null
  return (
    <>
      <Legend candle={shown} indicators={indicators} isLive={isLive} measure={measure} pool={pool} timeframe={timeframe} />
      <CandleCanvas key={timeframe} candles={candles} follow={follow} indicators={indicators} measure={measure} timeframe={timeframe} label={`Chart ${MEASURES[measure].label()}, volume, ${pool.name}`} onFollowChange={onFollowChange} onPick={setPickedAt} onReady={onReady} />
    </>
  )
}

export const PoolChart = ({ pool }: { pool: Pool }) => {
  const hold = useHold()
  const [timeframe, setTimeframe] = useSavedChoice<Timeframe>("timeframe", TIMEFRAMES, "1m")
  const { data, error, reload } = useRemote<PoolCandles>(`/api/chart/${pool.address}?kind=${pool.kind}&timeframe=${timeframe}`, hold)
  const measures = measuresOf(pool)
  const [preferred, setMeasure] = useSavedChoice<Measure>("chartMeasure", MEASURE_KEYS, "marketCap")
  const measure = measures.includes(preferred) ? preferred : "price"
  const live = useLiveCandles(pool, timeframe, data?.candles ?? [])
  const candles = useMemo(
    () => (data === null ? null : toMeasure({ ...data, candles: repairCandles(joinCandles([data.candles, live.candles])) }, pool, measure)),
    [data, live.candles, pool, measure]
  )
  const [bandsSwitch, setBandsSwitch] = useSavedChoice<Switch>("bollinger", SWITCH, "on")
  const [trendSwitch, setTrendSwitch] = useSavedChoice<Switch>("supertrend", SWITCH, "on")
  const [momentumSwitch, setMomentumSwitch] = useSavedChoice<Switch>("stochastic", SWITCH, "on")
  const indicatorSwitch: Record<IndicatorKey, Switch> = { bands: bandsSwitch, trend: trendSwitch, momentum: momentumSwitch }
  const setIndicatorSwitch: Record<IndicatorKey, (choice: Switch) => void> = { bands: setBandsSwitch, trend: setTrendSwitch, momentum: setMomentumSwitch }
  const activeIndicators = INDICATOR_KEYS.filter((key) => indicatorSwitch[key] === "on")
  const toggleIndicator = (key: IndicatorKey) => {
    setIndicatorSwitch[key](activeIndicators.includes(key) ? "off" : "on")
  }
  const indicators = useMemo((): Indicators => ({
    bands: bandsSwitch === "on" ? bollinger(candles ?? []) : null,
    trend: trendSwitch === "on" ? supertrend(candles ?? []) : null,
    momentum: momentumSwitch === "on" ? stochastic(candles ?? []) : null
  }), [candles, bandsSwitch, trendSwitch, momentumSwitch])
  const [chart, setChart] = useState<IChartApi | null>(null)
  const [follow, setFollow] = useState(true)
  const stopFollow = useCallback(() => setFollow(false), [])

  useEffect(() => {
    setFollow(true)
  }, [pool.address, timeframe])

  /** Candle terbaru di layar tetap di tempatnya. */
  const zoom = (factor: number) => {
    const range = chart?.timeScale().getVisibleLogicalRange()
    if (!chart || !range || candles === null) return
    const count = Math.min(Math.max(candles.length, FIRST_VISIBLE), Math.max(MIN_VISIBLE, (range.to - range.from) * factor))
    chart.timeScale().setVisibleLogicalRange({ from: range.to - count, to: range.to })
  }

  const toggleFollow = () => {
    if (follow) {
      setFollow(false)
      return
    }
    setFollow(true)
  }

  return (
    <Frame
      toolbar={
        <>
          <Menu
            className="timeframe-menu"
            label={say("Durasi candle", "Candle length")}
            options={TIMEFRAMES.map((key) => ({ key, content: <Choice isActive={key === timeframe}><span>{timeframeLabel(key)}</span></Choice> }))}
            selected={timeframe}
            onChoose={setTimeframe}
          >
            <span>{timeframe}</span>
          </Menu>
          <Menu
            className="measure-menu"
            label={say("Tampilkan harga atau market cap", "Show price or market cap")}
            options={measures.map((key) => ({ key, content: <Choice isActive={key === measure}><span>{MEASURES[key].label()}</span></Choice> }))}
            selected={measure}
            onChoose={setMeasure}
          >
            <span>{MEASURES[measure].label()}</span>
          </Menu>
          <Menu
            className="indicator-menu"
            label={say("Pilih indikator", "Choose indicators")}
            options={INDICATOR_KEYS.map((key) => ({ key, content: <Choice isActive={activeIndicators.includes(key)}><span>{INDICATORS[key].name()} <small>{INDICATORS[key].settings}</small></span></Choice> }))}
            selected={activeIndicators}
            onChoose={toggleIndicator}
          >
            <span>{say("Indikator", "Indicators")}</span>
          </Menu>
          <div className="zoom">
            <button type="button" className="follow" aria-pressed={follow} disabled={chart === null} onClick={toggleFollow}>{say("Otomatis", "Auto")}</button>
            <button type="button" aria-label={say("Perkecil chart", "Zoom out")} disabled={chart === null} onClick={() => zoom(ZOOM_STEP)}><Icon name="minus" /></button>
            <button type="button" aria-label={say("Perbesar chart", "Zoom in")} disabled={chart === null} onClick={() => zoom(1 / ZOOM_STEP)}><Icon name="plus" /></button>
          </div>
        </>
      }
    >
      <div className="plot" {...hold.handlers}>
        {candles !== null && candles.length > 0
          ? <Plot candles={candles} follow={follow} indicators={indicators} isLive={live.isLive} measure={measure} pool={pool} timeframe={timeframe} onFollowChange={stopFollow} onReady={setChart} />
          : candles !== null
          ? <p className="chart-empty">{say("Belum ada transaksi.", "No trades yet.")}</p>
          : data !== null
          ? <p className="chart-empty">{say("Market cap belum bisa dihitung. Untuk sekarang, pilih Harga.", "Market cap isn't available yet. Choose Price for now.")}</p>
          : error === null
          ? <div className="canvas bone" />
          : <div className="chart-empty"><p>{tell(error)}</p><button type="button" className="button" onClick={reload}>{say("Coba lagi", "Try again")}</button></div>}
      </div>
    </Frame>
  )
}
