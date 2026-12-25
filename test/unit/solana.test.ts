import { address } from "@solana/addresses"
import { expect, test } from "bun:test"
import { verifyPool } from "../../src/domain/Risk.ts"
import { binArrayAddress, binArrayIndex, decodeBinArray, decodePoolState } from "../../src/solana/DlmmAccounts.ts"
import { decodeMint } from "../../src/solana/Mints.ts"
import { binArray, capturedAt, mintData, pairData, pools, slot } from "./fixtures.ts"

const cases = [["SOL/USDC", pools.solUsdc, 0], ["saham token yang pernah split", pools.scaled, 1], ["base berada di token Y", pools.solFirst, 2]] as const

for (const [name, pool, i] of cases) {
  test(`harga dari akun LbPair cocok dengan indeks Meteora: ${name}`, () => {
    const state = decodePoolState(pool.address, pairData(i), slot)
    expect(state).not.toBeNull()
    if (state === null) return
    expect(state.binStep).toBe(pool.binStep)
    expect(state.baseFeePct).toBeCloseTo(pool.baseFeePct, 6)
    expect(verifyPool(pool, state).kind).toBe("verified")
  })
}

test("pool dengan token yang tertukar atau harga yang meleset ditolak", () => {
  const state = decodePoolState(pools.solUsdc.address, pairData(0), slot)
  if (state === null) throw new Error("fixture rusak")
  expect(verifyPool(pools.solUsdc, { ...state, mintX: state.mintY }).kind).toBe("mismatch")
  expect(verifyPool(pools.solUsdc, { ...state, activeBin: state.activeBin + 400 }).kind).toBe("mismatch")
  expect(verifyPool(pools.solUsdc, { ...state, enabled: false }).kind).toBe("mismatch")
})

test("akun yang bukan LbPair tidak pernah terbaca sebagai pool", () => {
  expect(decodePoolState(pools.solUsdc.address, new Uint8Array(904), slot)).toBeNull()
})

test("bin di bawah harga aktif berisi USDC dan di atasnya berisi SOL", async () => {
  const state = decodePoolState(pools.solUsdc.address, pairData(0), slot)
  if (state === null) throw new Error("fixture rusak")
  expect(await binArrayAddress(pools.solUsdc.address, binArray.index)).toBe(address(binArray.address))
  const bins = decodeBinArray(binArray.data, binArray.index, pools.solUsdc)
  expect(bins).toHaveLength(70)
  expect(bins.filter(({ id }) => id < state.activeBin - 5).every(({ baseAmount }) => baseAmount === 0)).toBe(true)
  expect(bins.filter(({ id }) => id > state.activeBin + 5).every(({ quoteAmount }) => quoteAmount === 0)).toBe(true)
  expect(bins.some(({ value }) => value > 0)).toBe(true)
})

test("indeks bin array untuk bin negatif dibulatkan ke bawah", () => {
  expect([-1, -70, -71, 0, 69, 70].map(binArrayIndex)).toEqual([-1, -1, -2, 0, 0, 1])
})

test("mint Token-2022 yang pernah split memakai pengali yang sedang berlaku", () => {
  const read = (now: number) => decodeMint({ address: pools.scaled.base.address, data: mintData[0], slot, now })
  expect(read(capturedAt)?.uiMultiplier).toBeCloseTo(1.4861347, 6)
  expect(read(0)?.uiMultiplier).toBe(1)
  expect(read(capturedAt)?.permanentDelegate).not.toBeUndefined()
})

test("USDC masih punya mint dan freeze authority", () => {
  const usdc = decodeMint({ address: address("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"), data: mintData[1], slot, now: capturedAt })
  expect(usdc?.mintAuthority).toBeString()
  expect(usdc?.freezeAuthority).toBeString()
  expect(usdc?.decimals).toBe(6)
})
