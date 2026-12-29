import type { Address } from "@solana/addresses"
import { expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { Tideonix } from "../../src/app/Tideonix.ts"
import { Meteora } from "../../src/meteora/Meteora.ts"
import { POOL_STATE_SLICE } from "../../src/solana/DlmmAccounts.ts"
import { DLMM_PROGRAM, SYSTEM_PROGRAM, TOKEN_PROGRAMS } from "../../src/solana/programs.ts"
import { SolanaRpc } from "../../src/solana/Rpc.ts"
import { Labels } from "../../src/wallets/Labels.ts"
import { binArray, pairData, pools, slot } from "./fixtures.ts"

const unused = Effect.die("tidak dipakai di tes ini")
const pool = pools.solUsdc
const baseMint = pool.base.address
const mintAccount = {
  owner: TOKEN_PROGRAMS["spl-token"],
  data: { program: "spl-token", parsed: { type: "mint", info: { decimals: 9, supply: "1000000000", mintAuthority: null, freezeAuthority: null } } }
}

test("inspect pool tidak membaca ulang mint untuk insiders dan tidak membaca ulang state pool untuk bin", async () => {
  const parsedCalls: Array<ReadonlyArray<Address>> = []
  const poolStateCalls: Array<ReadonlyArray<Address>> = []
  let poolsAtCalls = 0
  const poolAccount = { owner: DLMM_PROGRAM, data: pairData(0).subarray(POOL_STATE_SLICE.offset, POOL_STATE_SLICE.offset + POOL_STATE_SLICE.length) }

  const rpc = SolanaRpc.of({
    parsedAccounts: (addresses) => {
      parsedCalls.push(addresses)
      return Effect.succeed({
        slot,
        value: addresses.map((address) => (address === baseMint ? mintAccount : null))
      })
    },
    accounts: (addresses, slice) => {
      if (slice?.offset === POOL_STATE_SLICE.offset && slice.length === POOL_STATE_SLICE.length) {
        poolStateCalls.push(addresses)
        return Effect.succeed({ slot, value: addresses.map(() => poolAccount) })
      }
      if (slice === undefined) {
        return Effect.succeed({ slot, value: addresses.map(() => ({ owner: DLMM_PROGRAM, data: binArray.data })) })
      }
      return Effect.succeed({ slot, value: addresses.map(() => ({ owner: SYSTEM_PROGRAM, data: new Uint8Array() })) })
    },
    scan: () => Effect.succeed({ slot, value: [] }),
    solBalances: () => unused,
    tradeOwners: () => unused,
    signatures: () => unused,
    largestTokenAccounts: () => Effect.succeed({ slot, value: [] })
  })

  const meteora = Meteora.of({
    screen: () => unused,
    pulses: () => unused,
    poolsOf: () => Effect.succeed({ matched: 1, pools: [pool] }),
    poolsAt: (addresses) => {
      poolsAtCalls += 1
      return Effect.succeed(addresses.includes(pool.address) ? [pool] : [])
    },
    candles: () => unused,
    lpRecord: () => unused
  })

  const layer = Tideonix.layerWithoutSources.pipe(Layer.provide([
    Layer.succeed(Meteora, meteora),
    Layer.succeed(SolanaRpc, rpc),
    Layer.succeed(Labels, Labels.of({ forToken: () => Effect.succeed(new Map()) }))
  ]))

  const report = await Effect.runPromise(
    Effect.flatMap(Tideonix, (tideonix) => tideonix.inspect(pool.address)).pipe(Effect.provide(layer))
  )

  expect(report.focus?.pool.address).toBe(pool.address)
  expect(poolsAtCalls).toBe(1)
  // Mint hanya dibaca sekali sebagai [pool], sekali sebagai [baseMint] (insiders memakai cache reportMints).
  expect(parsedCalls.filter((call) => call.length === 1 && call[0] === baseMint).length).toBe(1)
  // State pool hanya dibaca sekali di readPoolCheck; readBins memakai state yang sudah ada.
  expect(poolStateCalls.length).toBe(1)
})

test("lpRecord di-cache agar wallet LP yang sama tidak diminta berulang ke Meteora", async () => {
  let requests = 0
  const http = HttpClient.make((request) => {
    requests += 1
    return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json({
      totalClosedPositions: 12,
      totalPnlSol: "3.5",
      totalPnlSolPctChange: "10",
      totalPnlUsd: "700"
    })))
  })
  const layer = Meteora.layerWithoutHttp.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http)))
  const [first, second] = await Effect.runPromise(
    Effect.flatMap(Meteora, (meteora) => Effect.all([
      meteora.lpRecord(pool.quote.address),
      meteora.lpRecord(pool.quote.address)
    ])).pipe(Effect.provide(layer))
  )
  expect(first).toEqual(second)
  expect(requests).toBe(1)
})

test("endpoint summary tidak menunggu scan holder, bin, atau histori LP", async () => {
  let scans = 0
  let lpCalls = 0
  let binReads = 0
  let poolStateReads = 0
  const poolAccount = { owner: DLMM_PROGRAM, data: pairData(0).subarray(POOL_STATE_SLICE.offset, POOL_STATE_SLICE.offset + POOL_STATE_SLICE.length) }

  const rpc = SolanaRpc.of({
    parsedAccounts: (addresses) =>
      Effect.succeed({ slot, value: addresses.map((address) => (address === baseMint ? mintAccount : null)) }),
    accounts: (addresses, slice) => {
      if (slice?.offset === POOL_STATE_SLICE.offset && slice.length === POOL_STATE_SLICE.length) {
        poolStateReads += 1
        return Effect.succeed({ slot, value: addresses.map(() => poolAccount) })
      }
      if (slice === undefined) {
        binReads += 1
        return Effect.succeed({ slot, value: addresses.map(() => ({ owner: DLMM_PROGRAM, data: binArray.data })) })
      }
      return Effect.succeed({ slot, value: addresses.map(() => ({ owner: SYSTEM_PROGRAM, data: new Uint8Array() })) })
    },
    scan: () => {
      scans += 1
      return Effect.succeed({ slot, value: [] })
    },
    solBalances: () => unused,
    tradeOwners: () => unused,
    signatures: () => unused,
    largestTokenAccounts: () => Effect.succeed({ slot, value: [] })
  })

  const meteora = Meteora.of({
    screen: () => unused,
    pulses: () => unused,
    poolsOf: () => Effect.succeed({ matched: 1, pools: [pool] }),
    poolsAt: (addresses) => Effect.succeed(addresses.includes(pool.address) ? [pool] : []),
    candles: () => unused,
    lpRecord: () => {
      lpCalls += 1
      return unused
    }
  })

  const layer = Tideonix.layerWithoutSources.pipe(Layer.provide([
    Layer.succeed(Meteora, meteora),
    Layer.succeed(SolanaRpc, rpc),
    Layer.succeed(Labels, Labels.of({ forToken: () => Effect.succeed(new Map()) }))
  ]))

  const { summary, bins, lps, holders } = await Effect.runPromise(
    Effect.flatMap(Tideonix, (tideonix) => Effect.gen(function*() {
      const summary = yield* tideonix.summary(pool.address)
      expect([scans, lpCalls, binReads]).toEqual([0, 0, 0])
      const bins = yield* tideonix.bins(pool.address)
      expect(binReads).toBe(1)
      const lps = yield* tideonix.lps(pool.address)
      const holders = yield* tideonix.holders(summary.mint)
      return { summary, bins, lps, holders }
    })).pipe(Effect.provide(layer))
  )

  expect(summary.focus?.pool.address).toBe(pool.address)
  expect(bins.pool).toBe(pool.address)
  expect(bins.bins.status).toBe("ok")
  expect(lps.pool).toBe(pool.address)
  expect(lps.lps.status).toBe("ok")
  expect(holders.mint).toBe(baseMint)
  expect(holders.holders.status).toBe("ok")
  // State pool tetap hanya dibaca sekali karena bins memakai state dari context summary.
  expect(poolStateReads).toBe(1)
})
