import { Schema } from "effect"
import { SolanaAddress } from "../domain/Address.ts"

const Token = Schema.Struct({
  address: SolanaAddress,
  name: Schema.String,
  symbol: Schema.String,
  decimals: Schema.Number,
  icon: Schema.String,
  is_verified: Schema.Boolean,
  holders: Schema.Number,
  total_supply: Schema.Number,
  price: Schema.Number,
  market_cap: Schema.Number,
  fdv: Schema.Number,
  created_at: Schema.Number,
  tags: Schema.Array(Schema.String),
  warnings: Schema.Array(Schema.Struct({
    type: Schema.String,
    message: Schema.String,
    severity: Schema.String
  })),
  organic_score: Schema.Number,
  top_holders_pct: Schema.Number,
  dev_balance_pct: Schema.Number,
  scaled_ui_config: Schema.optional(Schema.NullOr(Schema.Struct({
    multiplier: Schema.Number,
    new_multiplier: Schema.Number,
    new_multiplier_effective_timestamp: Schema.Number
  })))
})
export type WireToken = typeof Token.Type

const discoveryFields = {
  pool_address: SolanaAddress,
  name: Schema.String,
  token_x: Token,
  token_y: Token,
  fee_pct: Schema.NullOr(Schema.Number),
  dynamic_fee_pct: Schema.Number,
  pool_created_at: Schema.NullOr(Schema.Number),
  is_blacklisted: Schema.Boolean,
  has_farm: Schema.Boolean,
  base_token_holders_change_pct: Schema.Number,
  base_token_market_cap_change_pct: Schema.Number,
  tvl: Schema.Number,
  tvl_change_pct: Schema.Number,
  active_tvl: Schema.Number,
  fee_active_tvl_ratio: Schema.Number,
  volume_active_tvl_ratio: Schema.Number,
  volume_tvl_ratio: Schema.Number,
  volume: Schema.Number,
  volume_change_pct: Schema.Number,
  fee: Schema.Number,
  fee_change_pct: Schema.Number,
  fee_tvl_ratio: Schema.Number,
  swap_count: Schema.Number,
  unique_lps: Schema.Number,
  unique_traders: Schema.Number,
  net_deposits: Schema.Number,
  total_deposits: Schema.Number,
  total_withdraws: Schema.Number,
  total_lps: Schema.Number,
  open_positions: Schema.Number,
  active_positions: Schema.Number,
  active_positions_pct: Schema.Number,
  positions_created: Schema.Number,
  permanent_lock_liquidity_pct: Schema.Number,
  vesting_lock_liquidity_pct: Schema.Number,
  pool_price: Schema.Number,
  max_price: Schema.Number,
  min_price: Schema.Number,
  volatility: Schema.Number,
  correlation: Schema.Number,
  price_trend: Schema.Array(Schema.Number)
}

const DiscoveryPool = Schema.Union([
  Schema.Struct({
    ...discoveryFields,
    pool_type: Schema.Literal("dlmm"),
    dlmm_params: Schema.Struct({ bin_step: Schema.Number })
  }),
  Schema.Struct({
    ...discoveryFields,
    pool_type: Schema.Literal("dlmm_pro"),
    dlmm_pro_params: Schema.Struct({ tick_spacing: Schema.Number })
  })
])
export type WireDiscoveryPool = typeof DiscoveryPool.Type

export const DiscoveryPage = Schema.Struct({
  total: Schema.Number,
  data: Schema.Array(DiscoveryPool)
})

export const PACE_TIMEFRAMES = ["30m", "1h", "2h", "4h", "12h", "24h"] as const

const PerWindow = Schema.Struct({
  "30m": Schema.Number,
  "1h": Schema.Number,
  "2h": Schema.Number,
  "4h": Schema.Number,
  "12h": Schema.Number,
  "24h": Schema.Number
})

const DlmmPool = Schema.Struct({
  address: SolanaAddress,
  volume: PerWindow,
  fees: PerWindow,
  fee_tvl_ratio: PerWindow,
  /** Hanya di DLMM Pro: bagian dari `fees` yang diterima limit order, bukan LP. */
  limit_order_fees: Schema.optional(PerWindow)
})
export type WireDlmmPool = typeof DlmmPool.Type

export const DlmmPage = Schema.Struct({ data: Schema.Array(DlmmPool) })

export const PoolSides = Schema.Struct({
  token_x: Schema.Struct({ address: SolanaAddress, price: Schema.Number }),
  token_y: Schema.Struct({ address: SolanaAddress, price: Schema.Number })
})

export const OhlcvPage = Schema.Struct({
  data: Schema.Array(Schema.Struct({
    timestamp: Schema.Number,
    open: Schema.Number,
    high: Schema.Number,
    low: Schema.Number,
    close: Schema.Number,
    volume: Schema.Number
  }))
})

export const PortfolioTotal = Schema.Struct({
  totalPnlUsd: Schema.FiniteFromString,
  totalPnlSol: Schema.optional(Schema.NullOr(Schema.FiniteFromString)),
  totalPnlSolPctChange: Schema.optional(Schema.NullOr(Schema.FiniteFromString)),
  totalClosedPositions: Schema.Number
})
