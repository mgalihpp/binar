import { CandlestickSeries, ColorType, createChart, HistogramSeries, type IChartApi, type ISeriesApi, TickMarkType, type Time, type UTCTimestamp } from "lightweight-charts"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { type Candle, joinCandles, orientCandle, type PoolCandles, scaleCandle } from "../../domain/Chart.ts"
import { isCommonQuote, type Pool, SOL_MINT, type Timeframe, TIMEFRAMES } from "../../domain/Pool.ts"
import { price, signedPercent, timeframeLabel, usd } from "../../report/format.ts"
import { currentLanguage, say, tell } from "../../report/language.ts"
import { useHold, useLiveCandles, useRemote, useSavedChoice } from "./data.ts"
import { Choice, Menu } from "./Menu.tsx"
import { Bone, Icon, toneOf } from "./parts.tsx"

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

interface Handles {
  readonly chart: IChartApi
  readonly prices: ISeriesApi<"Candlestick">
  readonly volumes: ISeriesApi<"Histogram">
  readonly good: string
  readonly bad: string
}

const draw = (box: HTMLElement): Handles => {
  const style = getComputedStyle(box)
  const color = (name: string) => style.getPropertyValue(name).trim()
  const [good, bad, line] = [color("--good"), color("--bad"), color("--separator")]
  const chart = createChart(box, {
    autoSize: true,
    layout: { background: { type: ColorType.Solid, color: color("--surface-1") }, textColor: color("--text-2"), fontFamily: style.fontFamily, fontSize: 11 },
    grid: { vertLines: { visible: false }, horzLines: { color: color("--surface-2") } },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.06, bottom: 0.28 } },
    timeScale: {
      borderColor: line,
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
  volumes.priceScale().applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } })
  return { chart, prices, volumes, good, bad }
}

interface CandleCanvasProps {
  readonly candles: ReadonlyArray<Candle>
  readonly label: string
  readonly measure: Measure
  readonly onPick: (openedAt: number | null) => void
  readonly onReady: (chart: IChartApi | null) => void
}

const CandleCanvas = ({ candles, label, measure, onPick, onReady }: CandleCanvasProps) => {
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
    prices.applyOptions({ priceFormat: { type: "custom", minMove: 10 ** (Math.floor(Math.log10(last.close)) - digits + 1), formatter: (value: number) => (value > 0 ? format(value) : "") } })
    prices.setData(candles.map(({ close, high, low, open, openedAt }) => ({ time: toChartTime(openedAt), open, high, low, close })))
    volumes.setData(candles.map(({ close, open, openedAt, volumeUsd }) => ({ time: toChartTime(openedAt), value: volumeUsd, color: `${close >= open ? good : bad}99` })))
    if (isPlaced.current) return
    isPlaced.current = true
    chart.timeScale().setVisibleLogicalRange({ from: candles.length - FIRST_VISIBLE, to: candles.length + 1 })
  }, [candles, measure])

  return <div ref={box} className="canvas" role="img" aria-label={label} />
}

const Caption = ({ candle, measure, pool }: { candle: Candle; measure: Measure; pool: Pool }) => {
  const { format } = MEASURES[measure]
  const change = (candle.close / candle.open - 1) * 100
  return (
    <figcaption>
      <span><b>{format(candle.close)}</b> {measure === "price" ? `${pool.quote.symbol} ` : ""}<span className={toneOf(change)}>{signedPercent(change)}</span></span>
      <span>Volume <b>{usd(candle.volumeUsd)}</b></span>
      <small>{format(candle.low)} {say("sampai", "to")} {format(candle.high)}</small>
      <small>{formatTime(candle.openedAt, { ...DATE, ...CLOCK })}</small>
    </figcaption>
  )
}

const ChartBones = () => (
  <>
    <figcaption aria-hidden="true">
      <span><Bone>0.0001234 SOL +12.3%</Bone></span><span><Bone>Volume $123K</Bone></span>
      <small><Bone>{say("0.0001 sampai 0.0002", "0.0001 to 0.0002")}</Bone></small><small><Bone>25 Des, 00.00</Bone></small>
    </figcaption>
    <div className="canvas bone" />
  </>
)

const Frame = ({ children, isLive, onZoom }: { children: ReactNode; isLive: boolean; onZoom: ((factor: number) => void) | null }) => (
  <section className="card">
    <figure className="chart">
      <div className="chart-head">
        <h2>Chart{isLive ? <span className="live-mark"><i />Live</span> : null}</h2>
        <button type="button" className="round" aria-label={say("Perkecil chart", "Zoom out")} disabled={onZoom === null} onClick={() => onZoom?.(ZOOM_STEP)}><Icon name="minus" /></button>
        <button type="button" className="round" aria-label={say("Perbesar chart", "Zoom in")} disabled={onZoom === null} onClick={() => onZoom?.(1 / ZOOM_STEP)}><Icon name="plus" /></button>
      </div>
      {children}
    </figure>
  </section>
)

export const PoolChartSkeleton = () => (
  <Frame isLive={false} onZoom={null}>
    <div className="chart-bar" aria-hidden="true"><span className="menu-trigger"><Bone>Market cap</Bone></span><span className="menu-trigger"><Bone>{timeframeLabel("30m")}</Bone></span></div>
    <ChartBones />
  </Frame>
)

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
  const [pickedAt, setPickedAt] = useState<number | null>(null)
  const [chart, setChart] = useState<IChartApi | null>(null)
  const shown = candles?.find(({ openedAt }) => openedAt === pickedAt) ?? candles?.at(-1)

  /** Candle terbaru di layar tetap di tempatnya. */
  const zoom = (factor: number) => {
    const range = chart?.timeScale().getVisibleLogicalRange()
    if (!chart || !range || candles === null) return
    const count = Math.min(Math.max(candles.length, FIRST_VISIBLE), Math.max(MIN_VISIBLE, (range.to - range.from) * factor))
    chart.timeScale().setVisibleLogicalRange({ from: range.to - count, to: range.to })
  }

  return (
    <Frame isLive={live.isLive && candles !== null} onZoom={chart === null ? null : zoom}>
      <div {...hold.handlers}>
        <div className="chart-bar">
          <Menu
            className="measure-menu"
            label={say("Yang ditampilkan", "Shown value")}
            options={measures.map((key) => ({ key, content: <Choice isActive={key === measure}><span>{MEASURES[key].label()}</span></Choice> }))}
            selected={measure}
            onChoose={setMeasure}
          >
            <span>{MEASURES[measure].label()}</span>
          </Menu>
          <Menu
            className="timeframe-menu"
            label={say("Lama satu candle", "Candle length")}
            options={TIMEFRAMES.map((key) => ({ key, content: <Choice isActive={key === timeframe}><span>{timeframeLabel(key)}</span></Choice> }))}
            selected={timeframe}
            onChoose={setTimeframe}
          >
            <span>{timeframeLabel(timeframe)}</span>
          </Menu>
        </div>
        {candles !== null && shown !== undefined
          ? (
            <>
              <Caption candle={shown} measure={measure} pool={pool} />
              <CandleCanvas key={timeframe} candles={candles} measure={measure} label={`Chart ${MEASURES[measure].label()}, volume, ${pool.name}`} onPick={setPickedAt} onReady={setChart} />
            </>
          )
          : candles !== null
          ? <p className="chart-empty">{say("Belum ada transaksi.", "No trades yet.")}</p>
          : data !== null
          ? <p className="chart-empty">{say("Market cap belum bisa dihitung. Pilih Harga dulu.", "Market cap is not available yet. Choose Price for now.")}</p>
          : error === null
          ? <ChartBones />
          : <div className="chart-empty"><p>{tell(error)}</p><button type="button" className="button" onClick={reload}>{say("Coba lagi", "Try again")}</button></div>}
      </div>
    </Frame>
  )
}
