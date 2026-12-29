import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import type { Address } from "@solana/addresses"
import { Context, Effect, Layer, Schema } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { SolanaAddress } from "../domain/Address.ts"
import { SourceError } from "../domain/Errors.ts"
import type { WalletLabel } from "../domain/Wallet.ts"
import { requestJson } from "../http.ts"
import { words } from "../domain/Words.ts"

const HOLDERS_URL = "https://datapi.jup.ag/v1/holders"
const LABELS_TIMEOUT_MS = 5_000
const LABELS_RETRIES = 1
const LABEL_FILE = new URL("../../data/wallet-labels.json", import.meta.url)

const JupiterHolder = Schema.Struct({
  address: SolanaAddress,
  walletCategories: Schema.optional(Schema.Array(Schema.String)),
  tags: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String }))),
  usernames: Schema.optional(Schema.Struct({
    twitter: Schema.optional(Schema.NullOr(Schema.Struct({ username: Schema.String })))
  }))
})
const JupiterHolders = Schema.Struct({ holders: Schema.Array(JupiterHolder) })

const LabelFile = Schema.fromJsonString(Schema.Array(Schema.Struct({
  address: SolanaAddress,
  name: Schema.String,
  kind: Schema.Literals(["kol", "top-trader", "exchange"]),
  twitter: Schema.optional(Schema.String),
  source: Schema.String
})))

/**
 * Jupiter pernah melabeli wallet bursa dan pool sebagai "influencer", jadi tag
 * infrastruktur selalu menang dan KOL wajib punya akun X yang tertaut.
 */
export const labelFromJupiter = (holder: typeof JupiterHolder.Type): WalletLabel | null => {
  const { address, tags = [], walletCategories = [] } = holder
  const twitter = holder.usernames?.twitter?.username ?? null
  const source = "Jupiter"
  const exchange = tags.find(({ id }) => id === "CEX")
  if (exchange !== undefined) return { address, name: exchange.name, kind: "exchange", twitter: null, source }
  if (tags.length > 0) return null
  if (walletCategories.includes("influencer") && twitter !== null) {
    return { address, name: `@${twitter}`, kind: "kol", twitter, source }
  }
  return walletCategories.includes("topPnl")
    ? { address, name: twitter === null ? "Top trader" : `@${twitter}`, kind: "top-trader", twitter, source }
    : null
}

const readLabelFile = Effect.gen(function*() {
  const invalid = () =>
    new SourceError({
      source: "label-file",
      reason: "invalid-data",
      words: words(
        "data/wallet-labels.json tidak bisa dibaca. Cek formatnya di README.",
        "Couldn't read data/wallet-labels.json. Check the format in the README."
      )
    })
  if (!existsSync(LABEL_FILE)) return []
  const text = yield* Effect.tryPromise({ try: () => readFile(LABEL_FILE, "utf8"), catch: invalid })
  const labels = yield* Schema.decodeUnknownEffect(LabelFile)(text).pipe(Effect.mapError(invalid))
  return labels.map((label): WalletLabel => ({ ...label, twitter: label.twitter ?? null }))
})

export class Labels extends Context.Service<Labels, {
  /** Label untuk wallet yang mungkin memegang `mint`. Kepemilikannya belum diperiksa. */
  readonly forToken: (mint: Address) => Effect.Effect<ReadonlyMap<Address, WalletLabel>, SourceError>
}>()("tideonix/wallets/Labels") {
  static readonly layer = Layer.effect(
    Labels,
    Effect.gen(function*() {
      const http = yield* HttpClient.HttpClient
      const ownLabels = yield* readLabelFile

      const forToken = Effect.fn("Labels.forToken")(function*(mint: Address) {
        const { holders } = yield* requestJson({
          source: "jupiter",
          label: "Jupiter holders",
          request: HttpClientRequest.get(`${HOLDERS_URL}/${mint}`),
          schema: JupiterHolders,
          timeoutMs: LABELS_TIMEOUT_MS,
          retries: LABELS_RETRIES
        }).pipe(Effect.provideService(HttpClient.HttpClient, http))
        const claimed = holders.map(labelFromJupiter).filter((label) => label !== null)
        return new Map([...claimed, ...ownLabels].map((label) => [label.address, label]))
      })

      return Labels.of({ forToken })
    })
  ).pipe(Layer.provide(FetchHttpClient.layer))
}
