import { CandlestickSeries, ColorType, createChart, HistogramSeries, type IChartApi, type ISeriesApi, TickMarkType, type Time, type UTCTimestamp } from "lightweight-charts"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { type Candle, orientCandle, type PoolCandles } from "../../domain/Chart.ts"
import { type Pool, type Timeframe, TIMEFRAMES } from "../../domain/Pool.ts"
import { price, signedPercent, timeframeLabel, usd } from "../../report/format.ts"
import { currentLanguage, say, tell } from "../../report/language.ts"
import { useHold, useRemote, useSavedChoice } from "./data.ts"
import { Choice, Menu } from "./Menu.tsx"
import { Bone, Card, Icon, toneOf } from "./parts.tsx"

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
  readonly onPick: (openedAt: number | null) => void
  readonly onReady: (chart: IChartApi | null) => void
}

const CandleCanvas = ({ candles, label, onPick, onReady }: CandleCanvasProps) => {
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
    // Ketelitian mengikuti besar harga, karena harga token bisa sekecil 0.0000001.
    prices.applyOptions({ priceFormat: { type: "custom", minMove: 10 ** (Math.floor(Math.log10(last.close)) - 4), formatter: (value: number) => (value > 0 ? price(value) : "") } })
    prices.setData(candles.map(({ close, high, low, open, openedAt }) => ({ time: toChartTime(openedAt), open, high, low, close })))
    volumes.setData(candles.map(({ close, open, openedAt, volumeUsd }) => ({ time: toChartTime(openedAt), value: volumeUsd, color: `${close >= open ? good : bad}99` })))
    if (isPlaced.current) return
    isPlaced.current = true
    chart.timeScale().setVisibleLogicalRange({ from: candles.length - FIRST_VISIBLE, to: candles.length + 1 })
  }, [candles])

  return <div ref={box} className="canvas" role="img" aria-label={label} />
}

const Caption = ({ candle, pool }: { candle: Candle; pool: Pool }) => {
  const change = (candle.close / candle.open - 1) * 100
  return (
    <figcaption>
      <span><b>{price(candle.close)}</b> {pool.quote.symbol} <span className={toneOf(change)}>{signedPercent(change)}</span></span>
      <span>Volume <b>{usd(candle.volumeUsd)}</b></span>
      <small>{price(candle.low)} {say("sampai", "to")} {price(candle.high)}</small>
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

const Frame = ({ children }: { children: ReactNode }) => <Card title={say("Harga dan volume", "Price and volume")}>{children}</Card>

export const PoolChartSkeleton = () => (
  <Frame>
    <figure className="chart">
      <div className="chart-bar" aria-hidden="true"><span className="menu-trigger"><Bone>{timeframeLabel("30m")}</Bone></span></div>
      <ChartBones />
    </figure>
  </Frame>
)

export const PoolChart = ({ now, pool }: { pool: Pool; now: number }) => {
  const hold = useHold()
  const [timeframe, setTimeframe] = useSavedChoice<Timeframe>("timeframe", TIMEFRAMES, now - pool.createdAt < DAY_MS ? "5m" : "30m")
  const { data, error, reload } = useRemote<PoolCandles>(`/api/chart/${pool.address}?timeframe=${timeframe}`, hold)
  const candles = useMemo(() => data?.candles.map((candle) => orientCandle(candle, pool.baseIsX)) ?? null, [data, pool.baseIsX])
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
    <Frame>
      <figure className="chart" {...hold.handlers}>
        <div className="chart-bar">
          <Menu
            className="timeframe-menu"
            label={say("Lama satu candle", "Candle length")}
            options={TIMEFRAMES.map((key) => ({ key, content: <Choice isActive={key === timeframe}><span>{timeframeLabel(key)}</span></Choice> }))}
            selected={timeframe}
            onChoose={setTimeframe}
          >
            <span>{timeframeLabel(timeframe)}</span>
          </Menu>
          <button type="button" className="round" aria-label={say("Perkecil chart", "Zoom out")} disabled={chart === null} onClick={() => zoom(ZOOM_STEP)}><Icon name="minus" /></button>
          <button type="button" className="round" aria-label={say("Perbesar chart", "Zoom in")} disabled={chart === null} onClick={() => zoom(1 / ZOOM_STEP)}><Icon name="plus" /></button>
        </div>
        {candles !== null && shown !== undefined
          ? (
            <>
              <Caption candle={shown} pool={pool} />
              <CandleCanvas key={timeframe} candles={candles} label={`${say("Chart harga dan volume", "Price and volume chart")} ${pool.name}`} onPick={setPickedAt} onReady={setChart} />
            </>
          )
          : candles !== null
          ? <p className="chart-empty">{say("Belum ada transaksi.", "No trades yet.")}</p>
          : error === null
          ? <ChartBones />
          : <div className="chart-empty"><p>{tell(error)}</p><button type="button" className="button" onClick={reload}>{say("Coba lagi", "Try again")}</button></div>}
      </figure>
    </Frame>
  )
}
