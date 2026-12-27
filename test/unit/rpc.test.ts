import type { Address } from "@solana/addresses"
import { expect, test } from "bun:test"
import { ConfigProvider, Effect, Layer } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { SolanaRpc } from "../../src/solana/Rpc.ts"
import { toResponse } from "../../src/web/api.ts"

const WALLET = "vmpGndfgUQwD45rKEsCQMRmZ6XF3J7BUdi8zk3rg7c8" as Address

const run = <A, E>(env: Record<string, string>, statusOf: (host: string) => number, use: (rpc: SolanaRpc["Service"]) => Effect.Effect<A, E>) => {
  const asked: Array<string> = []
  const http = HttpClient.make((request, url) => {
    asked.push(url.hostname)
    const status = statusOf(url.hostname)
    const isAccounts = JSON.stringify(request.body.toJSON()).includes("getMultipleAccounts")
    const result = isAccounts ? { context: { slot: 1 }, value: [{ lamports: 2_000_000_000 }] } : [{ signature: "sig", err: null }]
    return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(status === 200 ? { result } : {}, { status })))
  })
  const layer = SolanaRpc.layerWithoutHttp.pipe(
    Layer.provide([Layer.succeed(HttpClient.HttpClient, http), ConfigProvider.layer(ConfigProvider.fromUnknown(env))])
  )
  return Effect.runPromise(Effect.flatMap(SolanaRpc, use).pipe(Effect.provide(layer))).then((value) => ({ value, asked }))
}

const BOTH = { SOLANA_RPC_URL: "https://akun.test", SOLANA_TRANSACTION_RPC_URL: "https://transaksi.test" }
const signatures = (rpc: SolanaRpc["Service"]) => rpc.signatures(WALLET, 5)
const balances = (rpc: SolanaRpc["Service"]) => rpc.solBalances([WALLET])

test("saldo dan transaksi dibagi ke dua RPC", async () => {
  expect((await run(BOTH, () => 200, balances)).asked).toEqual(["akun.test"])
  expect((await run(BOTH, () => 200, signatures)).asked).toEqual(["transaksi.test"])
})

test("RPC yang membatasi, menolak, atau rusak langsung digantikan RPC satunya", async () => {
  for (const status of [429, 403, 503]) {
    const { asked, value } = await run(BOTH, (host) => (host === "transaksi.test" ? status : 200), signatures)
    expect([asked, value]).toEqual([["transaksi.test", "akun.test"], { found: ["sig"], isComplete: true }])
  }
  expect((await run(BOTH, (host) => (host === "akun.test" ? 429 : 200), balances)).value).toEqual([2])
})

test("satu RPC dipakai untuk semuanya, dan tanpa RPC sendiri memakai yang publik", async () => {
  const one = { SOLANA_RPC_URL: "https://akun.test" }
  expect((await run(one, () => 200, signatures)).asked).toEqual(["akun.test"])
  expect((await run({}, () => 200, signatures)).asked).toEqual(["solana-rpc.publicnode.com"])
  expect((await run({}, () => 200, balances)).asked).toEqual(["api.mainnet-beta.solana.com"])
})

test("hanya jawaban lengkap yang disimpan lama di CDN", async () => {
  const cdn = async (isComplete: boolean) => (await Effect.runPromise(toResponse(Effect.succeed([]), () => isComplete, 86_400))).headers.get("vercel-cdn-cache-control")
  expect([await cdn(true), await cdn(false)]).toEqual(["max-age=86400", "no-store"])
})
