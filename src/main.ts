import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { Tideonix, DEFAULT_FILTER } from "./app/Tideonix.ts"
import { parseAddress } from "./domain/Address.ts"
import type { Document } from "./report/Document.ts"
import { radarDocument } from "./report/radarDocument.ts"
import { screenDocument } from "./report/screenDocument.ts"
import { toTerminal } from "./report/terminal.ts"
import { tokenDocument } from "./report/tokenDocument.ts"
import { runTelegramBot } from "./telegram/bot.ts"
import { runWeb } from "./web/server.ts"
import { say, setLanguage, tell } from "./report/language.ts"

// Dipasang sebelum perintah dibuat, karena teks bantuannya ikut memakai bahasa ini.
setLanguage((process.env["TIDEONIX_LANGUAGE"] ?? process.env["BINAR_LANGUAGE"]) === "en" ? "en" : "id")

const WIDTH_WITHOUT_TERMINAL = 160

const print = (document: Document) =>
  Console.log(toTerminal(document, {
    width: process.stdout.columns ?? WIDTH_WITHOUT_TERMINAL,
    hasColor: process.stdout.isTTY === true && process.env["NO_COLOR"] === undefined
  }))

const json = Flag.Boolean("json").pipe(
  Flag.withDescription(say("Cetak data mentah sebagai JSON", "Print raw data as JSON")),
  Flag.withDefault(false)
)

const screen = Command.make(
  "screen",
  {
    limit: Flag.Int("limit").pipe(Flag.withAlias("n"), Flag.withDescription(say("Jumlah pool", "Number of pools")), Flag.withDefault(20)),
    minTvl: Flag.Int("min-tvl").pipe(Flag.withDescription(say("TVL minimal dalam USD", "Minimum TVL in USD")), Flag.withDefault(DEFAULT_FILTER.minTvl)),
    minVolume: Flag.Int("min-volume").pipe(
      Flag.withDescription(say("Volume 24 jam minimal dalam USD", "Minimum 24h volume in USD")),
      Flag.withDefault(DEFAULT_FILTER.minVolume)
    ),
    detail: Flag.Boolean("detail").pipe(
      Flag.withAlias("d"),
      Flag.withDescription(say("Tampilkan semua data tiap pool", "Show all data for each pool")),
      Flag.withDefault(false)
    ),
    json
  },
  Effect.fn(function*({ detail, json, limit, minTvl, minVolume }) {
    const tideonix = yield* Tideonix
    const result = yield* tideonix.screen({ minTvl, minVolume })
    yield* json
      ? Console.log(JSON.stringify({ ...result, pools: result.pools.slice(0, limit) }, null, 2))
      : print(screenDocument(result, { limit, showsDetail: detail }))
  })
).pipe(Command.withDescription(say("Cari pool DLMM terbaik saat ini", "Find the best DLMM pools right now")))

const token = Command.make(
  "token",
  { address: Argument.String(say("alamat", "address")).pipe(Argument.withDescription(say("Alamat token, alamat pool, atau tautannya", "Token address, pool address, or a link"))), json },
  Effect.fn(function*({ address, json }) {
    const tideonix = yield* Tideonix
    const report = yield* tideonix.inspect(yield* parseAddress(address))
    yield* json ? Console.log(JSON.stringify(report, null, 2)) : print(tokenDocument(report))
  })
).pipe(Command.withDescription(say("Laporan token: KOL, smart LP, whale, keamanan, dan pool terbaik", "Token report: KOLs, smart LPs, whales, safety, and the best pool")))

const radar = Command.make(
  "radar",
  {
    watch: Flag.Boolean("watch").pipe(
      Flag.withAlias("w"),
      Flag.withDescription(say("Perbarui otomatis tiap menit", "Refresh every minute")),
      Flag.withDefault(false)
    ),
    json
  },
  Effect.fn(function*({ json, watch }) {
    const tideonix = yield* Tideonix
    const show = tideonix.radar.pipe(
      Effect.flatMap((result) => (json ? Console.log(JSON.stringify(result, null, 2)) : print(radarDocument(result))))
    )
    yield* watch ? show.pipe(Effect.andThen(Effect.sleep("1 minute")), Effect.forever) : show
  })
).pipe(Command.withDescription(say("Pool yang volume atau jumlah LP-nya sedang melonjak", "Pools with a spike in volume or LPs")))

const web = Command.make("web", {}, () => runWeb).pipe(Command.withDescription(say("Buka tampilan web", "Open the web app")))
const telegram = Command.make("telegram", {}, () => runTelegramBot).pipe(Command.withDescription(say("Jalankan bot Telegram", "Run the Telegram bot")))
const serve = Command.make("serve", {}, () =>
  Effect.all([runWeb, runTelegramBot], { concurrency: "unbounded", discard: true })
).pipe(Command.withDescription(say("Jalankan web dan bot Telegram sekaligus", "Run the web app and the Telegram bot together")))

Command.make("tideonix").pipe(
  Command.withDescription(say("Cari dan cek pool Meteora DLMM, dengan data yang dicek ke Solana", "Find and check Meteora DLMM pools, with data checked on Solana")),
  Command.withSubcommands([screen, token, radar, web, telegram, serve]),
  Command.run({ version: "0.1.0" }),
  Effect.catchTags({
    SourceError: ({ words }) => failWith(tell(words)),
    UserInputError: ({ words }) => failWith(tell(words))
  }),
  Effect.provide(Tideonix.layer),
  Effect.provide(BunServices.layer),
  BunRuntime.runMain
)

function failWith(message: string) {
  return Console.error(message).pipe(Effect.andThen(Effect.sync(() => {
    process.exitCode = 1
  })))
}
