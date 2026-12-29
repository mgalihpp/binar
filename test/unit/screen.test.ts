import { type Address, address, getAddressEncoder } from "@solana/addresses"
import { expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { Tideonix } from "../../src/app/Tideonix.ts"
import { SourceError } from "../../src/domain/Errors.ts"
import type { Pool } from "../../src/domain/Pool.ts"
import { words } from "../../src/domain/Words.ts"
import { Meteora } from "../../src/meteora/Meteora.ts"
import { SYSTEM_PROGRAM, TOKEN_PROGRAMS } from "../../src/solana/programs.ts"
import { type RawAccount, SolanaRpc } from "../../src/solana/Rpc.ts"
import { Labels } from "../../src/wallets/Labels.ts"
import { makeApi } from "../../src/web/api.ts"
import { NO_FILTERS, screenApiUrl } from "../../src/web/ui/poolFilters.ts"
import { pools } from "./fixtures.ts"

const MINT = address("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263")
const WALLET = pools.solUsdc.quote.address
const unused = Effect.die("tidak dipakai di tes ini")

const poolWithDev = (devBalancePct: number): Pool => ({
  ...pools.solUsdc,
  base: { ...pools.solUsdc.base, address: MINT, isVerified: false, holders: 2_650, topHoldersPct: 20, devBalancePct }
})

const holding = (owner: Address, amount: number): RawAccount & { address: Address } => {
  const data = Buffer.alloc(40)
  data.set(getAddressEncoder().encode(owner), 0)
  data.writeBigUInt64LE(BigInt(amount), 32)
  return { address: owner, owner: TOKEN_PROGRAMS["spl-token"], data }
}

const mintAccount = {
  owner: TOKEN_PROGRAMS["spl-token"],
  data: { program: "spl-token", parsed: { type: "mint", info: { decimals: 0, supply: "1000", mintAuthority: null, freezeAuthority: null } } }
}

/** `walletAmount` dari 1000 token adalah isi wallet terbesar di chain. */
const screenDev = async (devBalancePct: number, walletAmount: number | "rpc-gagal") => {
  let scans = 0
  const rpc = SolanaRpc.of({
    accounts: (addresses) => Effect.succeed({ slot: 1, value: addresses.map(() => ({ owner: SYSTEM_PROGRAM, data: new Uint8Array() })) }),
    parsedAccounts: (addresses) => Effect.succeed({ slot: 1, value: addresses.map(() => mintAccount) }),
    scan: () => {
      scans += 1
      return walletAmount === "rpc-gagal"
        ? Effect.fail(new SourceError({ source: "solana", reason: "rejected", words: words("gagal", "failed") }))
        : Effect.succeed({ slot: 1, value: [holding(WALLET, walletAmount)] })
    },
    solBalances: () => unused,
    tradeOwners: () => unused,
    signatures: () => unused,
    largestTokenAccounts: () => unused
  })
  const meteora = Meteora.of({
    screen: () => Effect.succeed({ matched: 1, pools: [poolWithDev(devBalancePct)] }),
    pulses: () => unused,
    poolsOf: () => unused,
    poolsAt: () => unused,
    candles: () => unused,
    lpRecord: () => unused
  })
  const layer = Tideonix.layerWithoutSources.pipe(Layer.provide([
    Layer.succeed(Meteora, meteora),
    Layer.succeed(SolanaRpc, rpc),
    Layer.succeed(Labels, Labels.of({ forToken: () => unused }))
  ]))
  const result = await Effect.runPromise(
    Effect.flatMap(Tideonix, (tideonix) => tideonix.screen({ minTvl: 0, minVolume: 0 })).pipe(Effect.provide(layer))
  )
  const [assessment] = result.pools
  if (assessment === undefined) throw new Error("pool hilang")
  return { dev: assessment.pool.base.devBalancePct, isBlocked: assessment.risks.some(({ message }) => message.en.startsWith("Dev holds")), scans }
}

test("daftar tidak menolak pool karena porsi dev Meteora yang dibantah data chain", async () => {
  expect(await screenDev(39, 50)).toEqual({ dev: 5, isBlocked: false, scans: 1 })
})

test("daftar tetap menolak pool bila wallet sebesar itu memang ada atau tidak bisa dicek", async () => {
  expect(await screenDev(39, 500)).toEqual({ dev: 39, isBlocked: true, scans: 1 })
  expect(await screenDev(39, "rpc-gagal")).toEqual({ dev: 39, isBlocked: true, scans: 1 })
})

test("daftar tidak memindai holder bila porsi dev tidak berbahaya", async () => {
  expect(await screenDev(5, 35)).toEqual({ dev: 5, isBlocked: false, scans: 0 })
})

test("URL /api/screen meneruskan batas TVL dan volume dari filter UI", () => {
  expect(screenApiUrl(NO_FILTERS)).toBe("/api/screen")
  expect(screenApiUrl({ ...NO_FILTERS, ranges: { tvl: { min: "1000", max: "" }, volume: { min: "3000", max: "" } } })).toBe("/api/screen")
  expect(screenApiUrl({ ...NO_FILTERS, ranges: { tvl: { min: "500", max: "" } } })).toBe("/api/screen?minTvl=500&minVolume=0")
  expect(screenApiUrl({ ...NO_FILTERS, ranges: { tvl: { min: "500", max: "" }, volume: { min: "2000", max: "" } } })).toBe("/api/screen?minTvl=500&minVolume=2000")
  expect(screenApiUrl({ ...NO_FILTERS, ranges: { volume: { min: "1500", max: "" } } })).toBe("/api/screen?minTvl=1000&minVolume=1500")
  expect(screenApiUrl({ ...NO_FILTERS, ranges: { tvl: { min: "20000", max: "" } } })).toBe("/api/screen?minTvl=20000&minVolume=3000")
})

test("api.screen meneruskan minTvl dan minVolume rendah sampai ke Meteora.screen", async () => {
  const seen: Array<{ readonly minTvl: number; readonly minVolume: number }> = []
  const rpc = SolanaRpc.of({
    accounts: (addresses) => Effect.succeed({ slot: 1, value: addresses.map(() => ({ owner: SYSTEM_PROGRAM, data: new Uint8Array() })) }),
    parsedAccounts: (addresses) => Effect.succeed({ slot: 1, value: addresses.map(() => mintAccount) }),
    scan: () => unused,
    solBalances: () => unused,
    tradeOwners: () => unused,
    signatures: () => unused,
    largestTokenAccounts: () => unused
  })
  const meteora = Meteora.of({
    screen: (filter) => {
      seen.push(filter)
      return Effect.succeed({ matched: 0, pools: [] })
    },
    pulses: () => unused,
    poolsOf: () => unused,
    poolsAt: () => unused,
    candles: () => unused,
    lpRecord: () => unused
  })
  const layer = Tideonix.layerWithoutSources.pipe(Layer.provide([
    Layer.succeed(Meteora, meteora),
    Layer.succeed(SolanaRpc, rpc),
    Layer.succeed(Labels, Labels.of({ forToken: () => unused }))
  ]))
  const url = screenApiUrl({ ...NO_FILTERS, ranges: { tvl: { min: "500", max: "" } } })
  const response = await Effect.runPromise(
    Effect.flatMap(makeApi, (api) => api.screen(`https://tideonix.test${url}`)).pipe(Effect.provide(layer))
  )
  expect(response.ok).toBe(true)
  expect(seen).toEqual([{ minTvl: 500, minVolume: 0 }])
})
