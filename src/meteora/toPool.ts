import { isBaseTokenX, type PaceWindow, type Pool, type PoolWindow, type Timeframe, type TokenInfo } from "../domain/Pool.ts"
import { PACE_TIMEFRAMES, type WireDiscoveryPool, type WireDlmmPool, type WireToken } from "./Wire.ts"

const HOURS = { "30m": 0.5, "1h": 1, "2h": 2, "4h": 4, "12h": 12, "24h": 24 } as const

const currentMultiplier = ({ scaled_ui_config: config }: WireToken, now: number): number => {
  if (config === undefined || config === null) return 1
  return now >= config.new_multiplier_effective_timestamp * 1000 ? config.new_multiplier : config.multiplier
}

const toToken = (wire: WireToken, now: number): TokenInfo => ({
  address: wire.address,
  symbol: wire.symbol.trim(),
  name: wire.name.trim(),
  icon: wire.icon,
  decimals: wire.decimals,
  uiMultiplier: currentMultiplier(wire, now),
  isVerified: wire.is_verified,
  holders: wire.holders,
  priceUsd: wire.price,
  marketCap: wire.market_cap,
  fdv: wire.fdv,
  totalSupply: wire.total_supply,
  createdAt: wire.created_at,
  organicScore: wire.organic_score,
  topHoldersPct: wire.top_holders_pct,
  devBalancePct: wire.dev_balance_pct,
  tags: wire.tags,
  warnings: wire.warnings
})

const toPace = (wire: WireDlmmPool): ReadonlyArray<PaceWindow> =>
  PACE_TIMEFRAMES.map((timeframe) => {
    const total = wire.fees[timeframe]
    const fee = Math.max(0, total - (wire.limit_order_fees?.[timeframe] ?? 0))
    return {
      timeframe,
      hours: HOURS[timeframe],
      fee,
      volume: wire.volume[timeframe],
      feeTvlPct: total > 0 ? wire.fee_tvl_ratio[timeframe] * (fee / total) : 0
    }
  })

/** `fee` DLMM Pro ikut menghitung jatah limit order, tapi `fee_tvl_ratio` hanya jatah LP. */
const lpFee = (wire: WireDiscoveryPool): number =>
  wire.pool_type === "dlmm" ? wire.fee : Math.min(wire.fee, (wire.fee_tvl_ratio / 100) * wire.tvl)

const invert = (price: number): number => (price > 0 ? 1 / price : 0)

/** `timeframe` harus sama dengan yang diminta ke API. */
export const toWindow = (wire: WireDiscoveryPool, timeframe: Timeframe): PoolWindow => {
  const baseIsX = isBaseTokenX(wire.token_x.address, wire.token_y.address)
  const orient = baseIsX ? (price: number) => price : invert
  const [minPrice, maxPrice] = baseIsX ? [wire.min_price, wire.max_price] : [invert(wire.max_price), invert(wire.min_price)]
  return {
    timeframe,
    volume: wire.volume,
    volumeChangePct: wire.volume_change_pct,
    fee: lpFee(wire),
    feeChangePct: wire.fee_change_pct,
    feeTvlPct: wire.fee_tvl_ratio,
    feeActiveTvlPct: wire.fee_active_tvl_ratio,
    volumeTvlPct: wire.volume_tvl_ratio,
    volumeActiveTvlPct: wire.volume_active_tvl_ratio,
    tvlChangePct: wire.tvl_change_pct,
    swapCount: wire.swap_count,
    uniqueTraders: wire.unique_traders,
    uniqueLps: wire.unique_lps,
    positionsCreated: wire.positions_created,
    netDeposits: wire.net_deposits,
    deposits: wire.total_deposits,
    withdrawals: wire.total_withdraws,
    holdersChangePct: wire.base_token_holders_change_pct,
    marketCapChangePct: wire.base_token_market_cap_change_pct,
    volatility: wire.volatility,
    correlation: wire.correlation,
    minPrice,
    maxPrice,
    priceTrend: wire.price_trend.map(orient)
  }
}

/** `wire` harus diminta dengan timeframe 24 jam. */
export const toPool = (wire: WireDiscoveryPool, pace: WireDlmmPool | undefined, now: number): Pool => {
  const baseIsX = isBaseTokenX(wire.token_x.address, wire.token_y.address)
  const orient = baseIsX ? (price: number) => price : invert
  const [base, quote] = baseIsX ? [wire.token_x, wire.token_y] : [wire.token_y, wire.token_x]
  const day = toWindow(wire, "24h")
  const windows = pace === undefined ? [] : toPace(pace)
  return {
    address: wire.pool_address,
    kind: wire.pool_type,
    name: `${base.symbol.trim()}/${quote.symbol.trim()}`,
    base: toToken(base, now),
    quote: toToken(quote, now),
    baseIsX,
    step: wire.pool_type === "dlmm" ? wire.dlmm_params.bin_step : wire.dlmm_pro_params.tick_spacing,
    baseFeePct: wire.fee_pct ?? 0,
    variableFeePct: wire.dynamic_fee_pct,
    createdAt: wire.pool_created_at ?? 0,
    isBlacklisted: wire.is_blacklisted,
    hasFarm: wire.has_farm,
    price: orient(wire.pool_price),
    tvl: wire.tvl,
    activeTvl: wire.active_tvl,
    totalLps: wire.total_lps,
    openPositions: wire.open_positions,
    activePositions: wire.active_positions,
    activePositionsPct: wire.active_positions_pct,
    permanentLockPct: wire.permanent_lock_liquidity_pct,
    vestingLockPct: wire.vesting_lock_liquidity_pct,
    day: wire.pool_type === "dlmm" ? day : { ...day, fee: windows.find(({ timeframe }) => timeframe === "24h")?.fee ?? day.fee },
    pace: windows
  }
}
