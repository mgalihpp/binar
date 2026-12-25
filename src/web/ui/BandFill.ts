import type { IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, SeriesAttachedParameter, SeriesType, Time } from "lightweight-charts"

export interface BandFillPoint {
  readonly time: Time
  readonly upper: number
  readonly lower: number
}

/** Mengisi warna di antara dua garis. lightweight-charts tidak punya bawaannya. */
export class BandFill implements ISeriesPrimitive<Time> {
  private readonly color: string
  private points: ReadonlyArray<BandFillPoint> = []
  private host: SeriesAttachedParameter<Time, SeriesType> | null = null
  private readonly views: ReadonlyArray<IPrimitivePaneView>

  constructor(color: string) {
    this.color = color
    const renderer: IPrimitivePaneRenderer = {
      draw: (target) => target.useMediaCoordinateSpace(({ context }) => this.fill(context))
    }
    this.views = [{ zOrder: () => "bottom", renderer: () => renderer }]
  }

  attached(host: SeriesAttachedParameter<Time, SeriesType>): void {
    this.host = host
  }

  detached(): void {
    this.host = null
  }

  paneViews(): ReadonlyArray<IPrimitivePaneView> {
    return this.views
  }

  setData(points: ReadonlyArray<BandFillPoint>): void {
    this.points = points
    this.host?.requestUpdate()
  }

  private fill(context: CanvasRenderingContext2D): void {
    if (this.host === null) return
    const { chart, series } = this.host
    const edge = (side: "upper" | "lower") =>
      this.points.flatMap((point) => {
        const x = chart.timeScale().timeToCoordinate(point.time)
        const y = series.priceToCoordinate(point[side])
        return x === null || y === null ? [] : [{ x, y }]
      })
    context.beginPath()
    for (const { x, y } of [...edge("upper"), ...edge("lower").reverse()]) context.lineTo(x, y)
    context.fillStyle = this.color
    context.fill()
  }
}
