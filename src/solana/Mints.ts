import type { Address } from "@solana/addresses"
import { Option, Schema } from "effect"
import type { MintFacts } from "../domain/Mint.ts"

const Authority = Schema.optional(Schema.NullOr(Schema.String))
const NO_PROGRAM = "11111111111111111111111111111111"

const Extension = Schema.Struct({ extension: Schema.String, state: Schema.optional(Schema.Unknown) })

const ParsedMint = Schema.Struct({
  program: Schema.Literals(["spl-token", "spl-token-2022"]),
  parsed: Schema.Struct({
    type: Schema.Literals(["mint"]),
    info: Schema.Struct({
      decimals: Schema.Number,
      supply: Schema.FiniteFromString,
      mintAuthority: Schema.NullOr(Schema.String),
      freezeAuthority: Schema.NullOr(Schema.String),
      extensions: Schema.optional(Schema.Array(Extension))
    })
  })
})

const FeeSchedule = Schema.Struct({ transferFeeBasisPoints: Schema.Number })
const STATES = {
  transferFeeConfig: Schema.Struct({
    transferFeeConfigAuthority: Authority,
    olderTransferFee: FeeSchedule,
    newerTransferFee: FeeSchedule
  }),
  permanentDelegate: Schema.Struct({ delegate: Authority }),
  transferHook: Schema.Struct({ programId: Authority }),
  defaultAccountState: Schema.Struct({ accountState: Schema.String }),
  scaledUiAmountConfig: Schema.Struct({
    multiplier: Schema.FiniteFromString,
    newMultiplier: Schema.FiniteFromString,
    newMultiplierEffectiveTimestamp: Schema.Number
  }),
  pausableConfig: Schema.Struct({ authority: Authority, paused: Schema.Boolean })
}

interface MintAccount {
  readonly address: Address
  readonly data: unknown
  readonly slot: number
  readonly now: number
}

/** Null bila akun itu bukan mint token. */
export const decodeMint = ({ address, data, now, slot }: MintAccount): MintFacts | null => {
  const decoded = Schema.decodeUnknownOption(ParsedMint)(data)
  if (Option.isNone(decoded)) return null
  const { parsed: { info }, program } = decoded.value
  const extensions = info.extensions ?? []
  const stateOf = (name: string): unknown => extensions.find(({ extension }) => extension === name)?.state

  const read = <S extends Schema.ConstraintDecoder<unknown>>(name: string, schema: S): S["Type"] | null =>
    Option.getOrNull(Schema.decodeUnknownOption(schema)(stateOf(name)))
  const fee = read("transferFeeConfig", STATES.transferFeeConfig)
  const hook = read("transferHook", STATES.transferHook)?.programId ?? null
  const scaled = read("scaledUiAmountConfig", STATES.scaledUiAmountConfig)
  const isRescaled = scaled !== null && now >= scaled.newMultiplierEffectiveTimestamp * 1000
  const uiMultiplier = isRescaled ? scaled.newMultiplier : scaled?.multiplier ?? 1
  const pausable = read("pausableConfig", STATES.pausableConfig)

  return {
    address,
    program,
    decimals: info.decimals,
    uiMultiplier,
    supply: (info.supply / 10 ** info.decimals) * uiMultiplier,
    mintAuthority: info.mintAuthority,
    freezeAuthority: info.freezeAuthority,
    permanentDelegate: read("permanentDelegate", STATES.permanentDelegate)?.delegate ?? null,
    // Dua jadwal fee bisa sama-sama berlaku di sekitar pergantian epoch, jadi ambil yang terbesar.
    transferFeeBps: fee === null
      ? 0
      : Math.max(fee.olderTransferFee.transferFeeBasisPoints, fee.newerTransferFee.transferFeeBasisPoints),
    transferFeeAuthority: fee?.transferFeeConfigAuthority ?? null,
    transferHookProgram: hook === NO_PROGRAM ? null : hook,
    defaultFrozen: read("defaultAccountState", STATES.defaultAccountState)?.accountState === "frozen",
    paused: pausable?.paused ?? false,
    pauseAuthority: pausable?.authority ?? null,
    nonTransferable: extensions.some(({ extension }) => extension === "nonTransferable"),
    slot
  }
}
