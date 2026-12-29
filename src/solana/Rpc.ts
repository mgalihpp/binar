import type { Address } from "@solana/addresses"
import { Config, Context, Effect, Layer, Option, Redacted, Schema, Semaphore } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { SolanaAddress } from "../domain/Address.ts"
import { SourceError } from "../domain/Errors.ts"
import { requestJson, retryPolicy } from "../http.ts"
import { words } from "../domain/Words.ts"
import { tradeOwners, type TransactionOwners, TransactionWire } from "./Transactions.ts"

const PUBLIC_RPC = "https://api.mainnet-beta.solana.com"
/** RPC publik Solana hanya melayani 10 `getTransaction` per 10 detik, terlalu sedikit untuk daftar trade. */
const PUBLIC_TRANSACTION_RPC = "https://solana-rpc.publicnode.com"
const LAMPORTS_PER_SOL = 1_000_000_000
const MAX_ACCOUNTS_PER_CALL = 100
const READ_TIMEOUT_MS = 15_000
/** Terukur: Helius gratis 10 per detik, dan Alchemy gratis mulai menolak di 12 sekaligus. */
const MAX_CONCURRENT = 8
const SCAN_TIMEOUT_MS = 25_000
const SCAN_RETRIES = 1

export interface DataSlice {
  readonly offset: number
  readonly length: number
}

export interface RawAccount {
  readonly owner: Address
  readonly data: Uint8Array
}

export interface AtSlot<A> {
  readonly slot: number
  readonly value: A
}

interface MemcmpFilter {
  readonly memcmp: { readonly offset: number; readonly bytes: string }
}
type AccountFilter = MemcmpFilter | { readonly dataSize: number }

interface ScanRequest {
  readonly program: Address
  readonly slice: DataSlice
  readonly filters: ReadonlyArray<AccountFilter>
}

/** Cadangan dipakai bila yang pertama menolak, bermasalah, atau kehabisan jatah. */
interface Urls {
  readonly first: Redacted.Redacted
  readonly spare: Redacted.Redacted | undefined
}

const Base64Data = Schema.Tuple([Schema.String, Schema.Literals(["base64"])])
const RawAccountWire = Schema.Struct({ owner: SolanaAddress, data: Base64Data })
const ParsedAccountWire = Schema.Struct({ owner: SolanaAddress, data: Schema.Unknown })
const BalanceWire = Schema.Struct({ lamports: Schema.Number })
const Context_ = Schema.Struct({ slot: Schema.Number })

const envelope = <S extends Schema.ConstraintDecoder<unknown>>(result: S) =>
  Schema.Struct({
    result: Schema.optional(result),
    error: Schema.optional(Schema.Struct({ code: Schema.Number, message: Schema.String }))
  })

const RawAccounts = envelope(Schema.Struct({ context: Context_, value: Schema.Array(Schema.NullOr(RawAccountWire)) }))
const ParsedAccounts = envelope(Schema.Struct({ context: Context_, value: Schema.Array(Schema.NullOr(ParsedAccountWire)) }))
const Balances = envelope(Schema.Struct({ context: Context_, value: Schema.Array(Schema.NullOr(BalanceWire)) }))
const ScannedAccounts = envelope(Schema.Struct({
  context: Context_,
  value: Schema.Array(Schema.Struct({ pubkey: SolanaAddress, account: RawAccountWire }))
}))
const Transaction = envelope(Schema.NullOr(TransactionWire))
const Signatures = envelope(Schema.Array(Schema.Struct({ signature: Schema.String, err: Schema.Unknown })))
const LargestAccounts = envelope(Schema.Struct({
  context: Context_,
  value: Schema.Array(Schema.Struct({ address: SolanaAddress, uiAmountString: Schema.FiniteFromString }))
}))

const toRawAccount = ({ data, owner }: typeof RawAccountWire.Type): RawAccount => ({
  owner,
  data: Buffer.from(data[0], "base64")
})

const chunk = <A>(items: ReadonlyArray<A>, size: number): ReadonlyArray<ReadonlyArray<A>> =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size))

const oldestSlot = (pages: ReadonlyArray<{ readonly context: { readonly slot: number } }>): number =>
  pages.length === 0 ? 0 : Math.min(...pages.map(({ context }) => context.slot))

export class SolanaRpc extends Context.Service<SolanaRpc, {
  /** Urutan hasil sama dengan urutan `addresses`; akun yang tidak ada menjadi null. */
  readonly accounts: (
    addresses: ReadonlyArray<Address>,
    slice?: DataSlice
  ) => Effect.Effect<AtSlot<ReadonlyArray<RawAccount | null>>, SourceError>
  /** Seperti `accounts`, tetapi datanya diurai oleh RPC (`jsonParsed`). */
  readonly parsedAccounts: (
    addresses: ReadonlyArray<Address>
  ) => Effect.Effect<AtSlot<ReadonlyArray<{ readonly owner: Address; readonly data: unknown } | null>>, SourceError>
  /** Saldo SOL. Wallet yang belum pernah menerima SOL bernilai nol. */
  readonly solBalances: (addresses: ReadonlyArray<Address>) => Effect.Effect<ReadonlyArray<number>, SourceError>
  /** Trader di transaksi yang gasnya dibayar wallet lain. */
  readonly tradeOwners: (mint: Address, signature: string) => Effect.Effect<TransactionOwners, SourceError>
  /** Transaksi berhasil terbaru yang menyentuh satu akun. `isComplete` false bila masih ada yang lebih lama. */
  readonly signatures: (address: Address, limit: number) => Effect.Effect<{ readonly found: ReadonlyArray<string>; readonly isComplete: boolean }, SourceError>
  readonly scan: (
    request: ScanRequest
  ) => Effect.Effect<AtSlot<ReadonlyArray<RawAccount & { readonly address: Address }>>, SourceError>
  readonly largestTokenAccounts: (
    mint: Address
  ) => Effect.Effect<AtSlot<ReadonlyArray<{ readonly address: Address; readonly amount: number }>>, SourceError>
}>()("tideonix/solana/SolanaRpc") {
  static readonly layerWithoutHttp = Layer.effect(
    SolanaRpc,
    Effect.gen(function*() {
      const http = yield* HttpClient.HttpClient
      const main = Option.getOrNull(yield* Config.option(Config.Redacted("SOLANA_RPC_URL")))
      const heavy = Option.getOrNull(yield* Config.option(Config.Redacted("SOLANA_TRANSACTION_RPC_URL")))
      const urlsOf = (fallback: string, ...urls: ReadonlyArray<Redacted.Redacted | null>): Urls => {
        const [first = Redacted.make(fallback), spare] = urls.filter((url) => url !== null)
        return { first, spare }
      }
      const accountUrls = urlsOf(PUBLIC_RPC, main, heavy)
      const scanUrls = urlsOf(PUBLIC_RPC, heavy, main)
      const transactionUrls = urlsOf(PUBLIC_TRANSACTION_RPC, heavy, main)
      const slots = yield* Semaphore.make(MAX_CONCURRENT)

      const call = Effect.fnUntraced(function*<A>(
        method: string,
        params: ReadonlyArray<unknown>,
        schema: Schema.ConstraintDecoder<{
          readonly result?: A | undefined
          readonly error?: { readonly code: number; readonly message: string } | undefined
        }>,
        timeoutMs: number,
        { first, spare }: Urls = accountUrls,
        retries = 3
      ) {
        const ask = (url: Redacted.Redacted) => requestJson({
          source: "solana",
          label: `Solana ${method}`,
          request: HttpClientRequest.post(Redacted.value(url)).pipe(
            HttpClientRequest.bodyJsonUnsafe({ jsonrpc: "2.0", id: 1, method, params })
          ),
          schema,
          timeoutMs,
          retries: 0
        })
        // Jeda sebelum mencoba lagi berada di luar antrean, supaya permintaan lain tidak ikut menunggu.
        const { error, result } = yield* (spare === undefined ? ask(first) : ask(first).pipe(Effect.catch(() => ask(spare)))).pipe(
          slots.withPermits(1),
          Effect.retry(retryPolicy(true, retries)),
          Effect.provideService(HttpClient.HttpClient, http)
        )
        if (result === undefined) {
          return yield* new SourceError({
            source: "solana",
            reason: "rejected",
            words: words(
              `Solana ${method}: ditolak RPC (kode ${error?.code ?? "tidak diketahui"})`,
              `Solana ${method}: rejected by the RPC (code ${error?.code ?? "unknown"})`
            )
          })
        }
        return result
      })

      const accounts = Effect.fn("SolanaRpc.accounts")(function*(
        addresses: ReadonlyArray<Address>,
        slice?: DataSlice
      ) {
        const options = { encoding: "base64", ...(slice === undefined ? {} : { dataSlice: slice }) }
        const pages = yield* Effect.forEach(
          chunk(addresses, MAX_ACCOUNTS_PER_CALL),
          (page) => call("getMultipleAccounts", [page, options], RawAccounts, READ_TIMEOUT_MS),
          { concurrency: 4 }
        )
        return {
          slot: oldestSlot(pages),
          value: pages.flatMap(({ value }) => value.map((account) => (account === null ? null : toRawAccount(account))))
        }
      })

      const parsedAccounts = Effect.fn("SolanaRpc.parsedAccounts")(function*(addresses: ReadonlyArray<Address>) {
        const pages = yield* Effect.forEach(
          chunk(addresses, MAX_ACCOUNTS_PER_CALL),
          (page) => call("getMultipleAccounts", [page, { encoding: "jsonParsed" }], ParsedAccounts, READ_TIMEOUT_MS),
          { concurrency: 4 }
        )
        return { slot: oldestSlot(pages), value: pages.flatMap(({ value }) => value) }
      })

      const solBalances = Effect.fn("SolanaRpc.solBalances")(function*(addresses: ReadonlyArray<Address>) {
        const pages = yield* Effect.forEach(
          chunk(addresses, MAX_ACCOUNTS_PER_CALL),
          (page) => call("getMultipleAccounts", [page, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }], Balances, READ_TIMEOUT_MS),
          { concurrency: 4 }
        )
        return pages.flatMap(({ value }) => value.map((account) => (account?.lamports ?? 0) / LAMPORTS_PER_SOL))
      })

      const readTradeOwners = Effect.fn("SolanaRpc.tradeOwners")(function*(mint: Address, signature: string) {
        const transaction = yield* call(
          "getTransaction",
          [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 1 }],
          Transaction,
          READ_TIMEOUT_MS,
          transactionUrls
        )
        if (transaction === null) {
          return yield* new SourceError({
            source: "solana",
            reason: "unavailable",
            words: words("Transaksi belum tersedia di RPC.", "The RPC doesn't have the transaction yet.")
          })
        }
        return tradeOwners(transaction, mint)
      })

      const signatures = Effect.fn("SolanaRpc.signatures")((address: Address, limit: number) =>
        call("getSignaturesForAddress", [address, { limit, commitment: "confirmed" }], Signatures, READ_TIMEOUT_MS, transactionUrls).pipe(
          Effect.map((all) => ({ found: all.flatMap(({ err, signature }) => (err === null ? [signature] : [])), isComplete: all.length < limit }))
        ))

      const scan = Effect.fn("SolanaRpc.scan")(({ filters, program, slice }: ScanRequest) =>
        call(
          "getProgramAccounts",
          [program, { encoding: "base64", withContext: true, dataSlice: slice, filters }],
          ScannedAccounts,
          SCAN_TIMEOUT_MS,
          scanUrls,
          SCAN_RETRIES
        ).pipe(
          Effect.map(({ context, value }) => ({
            slot: context.slot,
            value: value.map(({ account, pubkey }) => ({ address: pubkey, ...toRawAccount(account) }))
          }))
        )
      )

      const largestTokenAccounts = Effect.fn("SolanaRpc.largestTokenAccounts")((mint: Address) =>
        call("getTokenLargestAccounts", [mint], LargestAccounts, READ_TIMEOUT_MS).pipe(
          Effect.map(({ context, value }) => ({
            slot: context.slot,
            value: value.map(({ address, uiAmountString }) => ({ address, amount: uiAmountString }))
          }))
        )
      )

      return SolanaRpc.of({ accounts, parsedAccounts, solBalances, tradeOwners: readTradeOwners, signatures, scan, largestTokenAccounts })
    })
  )

  static readonly layer = SolanaRpc.layerWithoutHttp.pipe(Layer.provide(FetchHttpClient.layer))
}
