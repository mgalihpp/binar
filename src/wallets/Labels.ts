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
    twitter: Schema.optional(Schema.NullOr(Schema.Struct({
      username: Schema.String,
      avatarUrl: Schema.optional(Schema.NullOr(Schema.String))
    })))
  }))
})
const JupiterHolders = Schema.Struct({ holders: Schema.Array(JupiterHolder) })

const LabelFile = Schema.fromJsonString(Schema.Array(Schema.Struct({
  address: SolanaAddress,
  name: Schema.String,
  kind: Schema.Literals(["kol", "top-trader", "exchange"]),
  twitter: Schema.optional(Schema.String),
  avatar: Schema.optional(Schema.String),
  emoji: Schema.optional(Schema.String),
  source: Schema.String
})))

const AVATAR_HOSTS = new Set(["pbs.twimg.com", "abs.twimg.com", "static.datapi.jup.ag"])

/** Emoji kosong atau berisi karakter kontrol tidak ditampilkan. */
export const cleanEmoji = (value: string | undefined): string | null => {
  const emoji = value?.trim() ?? ""
  return emoji === "" || /\p{Cc}/u.test(emoji) ? null : emoji
}

/** Hanya foto profil X yang aman dimuat di halaman. */
export const cleanAvatar = (value: string | undefined): string | null => {
  if (value === undefined || value.trim() === "") return null
  try {
    const url = new URL(value)
    if (url.protocol !== "https:" || !AVATAR_HOSTS.has(url.hostname)) return null
    return url.toString()
  } catch {
    return null
  }
}

/**
 * Jupiter pernah melabeli wallet bursa dan pool sebagai "influencer", jadi tag
 * infrastruktur selalu menang dan KOL wajib punya akun X yang tertaut.
 */
export const labelFromJupiter = (holder: typeof JupiterHolder.Type): WalletLabel | null => {
  const { address, tags = [], walletCategories = [] } = holder
  const twitter = holder.usernames?.twitter?.username ?? null
  const avatar = cleanAvatar(holder.usernames?.twitter?.avatarUrl ?? undefined)
  const source = "Jupiter"
  const exchange = tags.find(({ id }) => id === "CEX")
  if (exchange !== undefined) return { address, name: exchange.name, kind: "exchange", twitter: null, avatar: null, emoji: null, source }
  if (tags.length > 0) return null
  if (walletCategories.includes("influencer") && twitter !== null) {
    return { address, name: `@${twitter}`, kind: "kol", twitter, avatar, emoji: null, source }
  }
  return walletCategories.includes("topPnl")
    ? { address, name: twitter === null ? "Top trader" : `@${twitter}`, kind: "top-trader", twitter, avatar, emoji: null, source }
    : null
}

export const readOwnLabelFile = Effect.gen(function*() {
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
  return labels.map((label): WalletLabel => ({
    ...label,
    twitter: label.twitter ?? null,
    avatar: cleanAvatar(label.avatar),
    emoji: cleanEmoji(label.emoji)
  }))
})

export class Labels extends Context.Service<Labels, {
  /** Label untuk wallet yang mungkin memegang `mint`. Kepemilikannya belum diperiksa. */
  readonly forToken: (mint: Address) => Effect.Effect<ReadonlyMap<Address, WalletLabel>, SourceError>
}>()("tideonix/wallets/Labels") {
  static readonly layer = Layer.effect(
    Labels,
    Effect.gen(function*() {
      const http = yield* HttpClient.HttpClient
      const ownLabels = yield* readOwnLabelFile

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
        const fromJupiter = new Map(claimed.map((label) => [label.address, label]))
        // Catatan sendiri tetap memakai nama dan emoji, tapi foto X diambil dari Jupiter bila catatannya belum punya.
        const merged = ownLabels.map((label): WalletLabel => {
          const other = fromJupiter.get(label.address)
          return {
            ...label,
            twitter: label.twitter ?? other?.twitter ?? null,
            avatar: label.avatar ?? other?.avatar ?? null
          }
        })
        return new Map([...claimed, ...merged].map((label) => [label.address, label]))
      })

      return Labels.of({ forToken })
    })
  ).pipe(Layer.provide(FetchHttpClient.layer))
}
