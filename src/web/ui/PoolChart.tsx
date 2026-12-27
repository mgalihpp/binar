import { CandlestickSeries, ColorType, createChart, HistogramSeries, type IChartApi, type ISeriesApi, LineSeries, LineStyle, TickMarkType, type Time, type UTCTimestamp } from "lightweight-charts"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { type Candle, joinCandles, orientCandle, type PoolCandles, scaleCandle } from "../../domain/Chart.ts"
import { BOLLINGER, bollinger, type BollingerPoint, STOCHASTIC, stochastic, type StochasticPoint } from "../../domain/Indicators.ts"
import { isCommonQuote, type Pool, SOL_MINT, type Timeframe, TIMEFRAMES } from "../../domain/Pool.ts"
import { price, signedPercent, timeframeLabel, usd } from "../../report/format.ts"
import { currentLanguage, say, tell } from "../../report/language.ts"
import { BandFill } from "./BandFill.ts"
import { useHold, useLiveCandles, useRemote, useSavedChoice } from "./data.ts"
import { Choice, Menu } from "./Menu.tsx"
import { Bone, Icon } from "./parts.tsx"

const DAY_MS = 86_400_000
const FIRST_VISIBLE = 60
const MIN_VISIBLE = 10
const ZOOM_STEP = 1.5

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
  momentum: { name: () => say("Stokastik", "Stochastic"), settings: `${STOCHASTIC.length}, ${STOCHASTIC.smoothK}, ${STOCHASTIC.smoothD}` }
} as const
type IndicatorKey = keyof typeof INDICATORS
const INDICATOR_KEYS = Object.keys(INDICATORS) as ReadonlyArray<IndicatorKey>

/** Null bila indikatornya dimatikan. */
interface Indicators {
  readonly bands: ReadonlyArray<BollingerPoint> | null
  readonly momentum: ReadonlyArray<StochasticPoint> | null
}

const BAND_LINES = ["upper", "middle", "lower"] as const
const STOCHASTIC_LIMITS = { upper: 80, lower: 20 } as const

interface Handles {
  readonly chart: IChartApi
  readonly prices: ISeriesApi<"Candlestick">
  readonly volumes: ISeriesApi<"Histogram">
  readonly bands: Readonly<Record<(typeof BAND_LINES)[number], ISeriesApi<"Line">>>
  readonly bandFill: BandFill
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
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.24, bottom: 0.2 } },
    timeScale: {
      borderColor: line,
      minimumHeight: 28,
      timeVisible: true,
      maxBarSpacing: 32,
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
  const [k, d] = [addLine("--primary", 1), addLine("--warn", 1)]
  // Skalanya tetap 0 sampai 100, supaya batas 20 dan 80 selalu di tempat yang sama.
  for (const series of [k, d]) series.applyOptions({ lastValueVisible: true })
  k.applyOptions({ priceFormat: { type: "custom", minMove: 1, formatter: (value: number) => value.toFixed(0) }, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) })
  d.applyOptions({ priceFormat: { type: "custom", minMove: 1, formatter: (value: number) => value.toFixed(0) } })
  k.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.08 } })
  const bandFill = new BandFill(`${color("--primary")}14`)
  const stochasticFill = new BandFill(`${color("--primary")}14`)
  bands.middle.attachPrimitive(bandFill)
  k.attachPrimitive(stochasticFill)
  for (const limit of Object.values(STOCHASTIC_LIMITS)) k.createPriceLine({ price: limit, color: color("--text-2"), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false })
  const [main, lower] = chart.panes()
  main?.setStretchFactor(3)
  lower?.setStretchFactor(1)
  return { chart, prices, volumes, bands, bandFill, stochasticFill, k, d, good, bad }
}

interface CandleCanvasProps {
  readonly candles: ReadonlyArray<Candle>
  readonly indicators: Indicators
  readonly label: string
  readonly measure: Measure
  readonly onPick: (openedAt: number | null) => void
  readonly onReady: (chart: IChartApi | null) => void
}

const CandleCanvas = ({ candles, indicators, label, measure, onPick, onReady }: CandleCanvasProps) => {
  const box = useRef<HTMLDivElement>(null)
  const handles = useRef<Handles>(null)
  const isPlaced = useRef(false)

  useEffect(() => {
    if (box.current === null) return
    const drawn = draw(box.current)
    handles.current = drawn
    isPlaced.current = false
    drawn.chart.subscribeCrosshairMove(({ time }) => onPick(time === undefined ? null : toMs(time)))
    onReady(drawn.chart)
    return () => {
      onReady(null)
      handles.current = null
      drawn.chart.remove()
    }
  }, [onPick, onReady])

  useEffect(() => {
    const last = candles.at(-1)
    if (handles.current === null || last === undefined) return
    const { bad, chart, good, prices, volumes } = handles.current
    const { digits, format } = MEASURES[measure]
    // Ketelitian mengikuti besar nilainya, karena harga token bisa sekecil 0.0000001.
    const minMove = 10 ** (Math.floor(Math.log10(last.close)) - digits + 1)
    // Garis nol di sumbu bisa meleset sedikit karena pembulatan, jadi yang di bawah minMove tidak ditulis.
    prices.applyOptions({ priceFormat: { type: "custom", minMove, formatter: (value: number) => (value >= minMove ? format(value) : "") } })
    prices.setData(candles.map(({ close, high, low, open, openedAt }) => ({ time: toChartTime(openedAt), open, high, low, close })))
    volumes.setData(candles.map(({ close, open, openedAt, volumeUsd }) => ({ time: toChartTime(openedAt), value: volumeUsd, color: `${close >= open ? good : bad}99` })))
    if (isPlaced.current) return
    isPlaced.current = true
    chart.timeScale().setVisibleLogicalRange({ from: candles.length - FIRST_VISIBLE, to: candles.length + 1 })
  }, [candles, measure])

  useEffect(() => {
    if (handles.current === null) return
    const { bandFill, bands, chart, d, k, stochasticFill } = handles.current
    for (const line of BAND_LINES) bands[line].setData((indicators.bands ?? []).map((point) => ({ time: toChartTime(point.openedAt), value: point[line] })))
    bandFill.setData((indicators.bands ?? []).map(({ lower, openedAt, upper }) => ({ time: toChartTime(openedAt), upper, lower })))
    const momentum = indicators.momentum ?? []
    stochasticFill.setData(momentum.map(({ openedAt }) => ({ time: toChartTime(openedAt), ...STOCHASTIC_LIMITS })))
    k.setData(momentum.map((point) => ({ time: toChartTime(point.openedAt), value: point.k })))
    d.setData(momentum.flatMap((point) => (point.d === null ? [] : [{ time: toChartTime(point.openedAt), value: point.d }])))
    chart.panes()[1]?.setVisible(indicators.momentum !== null)
  }, [indicators])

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
  readonly isLive: boolean
  readonly measure: Measure
  readonly onReady: (chart: IChartApi | null) => void
  readonly pool: Pool
  readonly timeframe: Timeframe
}

/** Candle yang ditunjuk kursor hanya milik legenda dan kanvasnya; toolbar tidak dirender ulang tiap gerakan kursor. */
const Plot = ({ candles, indicators, isLive, measure, onReady, pool, timeframe }: PlotProps) => {
  const [pickedAt, setPickedAt] = useState<number | null>(null)
  const shown = candles.find(({ openedAt }) => openedAt === pickedAt) ?? candles.at(-1)
  if (shown === undefined) return null
  return (
    <>
      <Legend candle={shown} indicators={indicators} isLive={isLive} measure={measure} pool={pool} timeframe={timeframe} />
      <CandleCanvas key={timeframe} candles={candles} indicators={indicators} measure={measure} label={`Chart ${MEASURES[measure].label()}, volume, ${pool.name}`} onPick={setPickedAt} onReady={onReady} />
    </>
  )
}

export const PoolChart = ({ now, pool }: { pool: Pool; now: number }) => {
  const hold = useHold()
  const [timeframe, setTimeframe] = useSavedChoice<Timeframe>("timeframe", TIMEFRAMES, now - pool.createdAt < DAY_MS ? "5m" : "30m")
  const { data, error, reload } = useRemote<PoolCandles>(`/api/chart/${pool.address}?kind=${pool.kind}&timeframe=${timeframe}`, hold)
  const measures = measuresOf(pool)
  const [preferred, setMeasure] = useSavedChoice<Measure>("chartMeasure", MEASURE_KEYS, "marketCap")
  const measure = measures.includes(preferred) ? preferred : "price"
  const live = useLiveCandles(pool, timeframe)
  const candles = useMemo(
    () => (data === null ? null : toMeasure({ ...data, candles: joinCandles([data.candles, live.candles]) }, pool, measure)),
    [data, live.candles, pool, measure]
  )
  const [bandsSwitch, setBandsSwitch] = useSavedChoice<Switch>("bollinger", SWITCH, "on")
  const [momentumSwitch, setMomentumSwitch] = useSavedChoice<Switch>("stochastic", SWITCH, "on")
  const activeIndicators = INDICATOR_KEYS.filter((key) => (key === "bands" ? bandsSwitch : momentumSwitch) === "on")
  const toggleIndicator = (key: IndicatorKey) => {
    const next = activeIndicators.includes(key) ? "off" : "on"
    if (key === "bands") setBandsSwitch(next)
    else setMomentumSwitch(next)
  }
  const indicators = useMemo((): Indicators => ({
    bands: bandsSwitch === "on" ? bollinger(candles ?? []) : null,
    momentum: momentumSwitch === "on" ? stochastic(candles ?? []) : null
  }), [candles, bandsSwitch, momentumSwitch])
  const [chart, setChart] = useState<IChartApi | null>(null)

  /** Candle terbaru di layar tetap di tempatnya. */
  const zoom = (factor: number) => {
    const range = chart?.timeScale().getVisibleLogicalRange()
    if (!chart || !range || candles === null) return
    const count = Math.min(Math.max(candles.length, FIRST_VISIBLE), Math.max(MIN_VISIBLE, (range.to - range.from) * factor))
    chart.timeScale().setVisibleLogicalRange({ from: range.to - count, to: range.to })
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
            <button type="button" aria-label={say("Perkecil chart", "Zoom out")} disabled={chart === null} onClick={() => zoom(ZOOM_STEP)}><Icon name="minus" /></button>
            <button type="button" aria-label={say("Perbesar chart", "Zoom in")} disabled={chart === null} onClick={() => zoom(1 / ZOOM_STEP)}><Icon name="plus" /></button>
          </div>
        </>
      }
    >
      <div className="plot" {...hold.handlers}>
        {candles !== null && candles.length > 0
          ? <Plot candles={candles} indicators={indicators} isLive={live.isLive} measure={measure} pool={pool} timeframe={timeframe} onReady={setChart} />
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
