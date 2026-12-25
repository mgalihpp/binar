import { Schema } from "effect"
import { expect, test } from "bun:test"
import { assessPool } from "../../src/domain/Assessment.ts"
import { verifyPool } from "../../src/domain/Risk.ts"
import { toPool } from "../../src/meteora/toPool.ts"
import { DiscoveryPage, DlmmPage } from "../../src/meteora/Wire.ts"
import { poolUrl } from "../../src/report/links.ts"
import { decodeProPoolState } from "../../src/solana/DlmmProAccounts.ts"
import mainnet from "../fixtures/mainnet-pro.json"

const wires = Schema.decodeUnknownSync(DiscoveryPage)({ total: 2, data: mainnet.pools.map(({ wire }) => wire) }).data
const paces = Schema.decodeUnknownSync(DlmmPage)({ data: mainnet.pools.map(({ pace }) => pace) }).data

const read = (i: number) => {
  const [wire, pace, raw] = [wires[i], paces[i], mainnet.pools[i]]
  if (wire === undefined || pace === undefined || raw === undefined) throw new Error("fixture tidak lengkap")
  const pool = toPool(wire, pace, mainnet.capturedAt)
  const state = decodeProPoolState(pool.address, Buffer.from(raw.account, "base64"), raw.slot)
  if (state === null) throw new Error("fixture rusak")
  return { wire, pace, pool, state }
}
const ordersOnly = read(0)
const withLps = read(1)

test("akun DLMM Pro cocok dengan indeks Meteora", () => {
  for (const { pool, state } of [ordersOnly, withLps]) {
    expect(pool.kind).toBe("dlmm_pro")
    expect(state.tickSpacing).toBe(pool.step)
    expect(verifyPool(pool, state).kind).toBe("verified")
  }
})

test("pool DLMM Pro dengan harga meleset, token tertukar, atau nonaktif ditolak", () => {
  const { pool, state } = withLps
  expect(verifyPool(pool, { ...state, sqrtPrice: state.sqrtPrice * 1.1 }).kind).toBe("mismatch")
  expect(verifyPool(pool, { ...state, mintX: state.mintY }).kind).toBe("mismatch")
  expect(verifyPool(pool, { ...state, enabled: false }).kind).toBe("mismatch")
})

test("fee yang seluruhnya milik limit order tidak dihitung sebagai pendapatan LP", () => {
  const { pace, pool, wire } = ordersOnly
  expect(pace.fees["24h"]).toBeGreaterThan(0)
  expect(pool.day.fee).toBe(0)
  expect(pool.pace.every(({ fee, feeTvlPct }) => fee === 0 && feeTvlPct === 0)).toBe(true)
  expect(toPool(wire, undefined, mainnet.capturedAt).day.fee).toBe(0)
  const { verdict } = assessPool({ pool, mints: [], now: mainnet.capturedAt, verification: verifyPool(pool, ordersOnly.state) })
  expect(verdict).not.toBe("layak")
})

test("pool yang fee-nya dari LP tetap memakai angka Meteora", () => {
  expect(withLps.pool.day.fee).toBeCloseTo(withLps.pace.fees["24h"], 6)
  expect(withLps.pool.day.fee).toBeGreaterThan(0)
})

test("tautan DLMM Pro menuju halaman Pro di Meteora", () => {
  expect(poolUrl(withLps.pool)).toBe(`https://app.meteora.ag/dlmm-pro/${withLps.pool.address}`)
})
