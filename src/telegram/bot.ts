import { Config, Context, Duration, Effect, Layer, Option, Ref, Schedule } from "effect"
import { Tideonix, DEFAULT_FILTER } from "../app/Tideonix.ts"
import { type RuleFile, ruleFile } from "../alerts/ruleFile.ts"
import { makeTradeWatcher } from "../alerts/tradeWatcher.ts"
import type { Address } from "@solana/addresses"
import { parseAddress } from "../domain/Address.ts"
import type { FindTraders } from "../domain/Trade.ts"
import { type SourceError, UserInputError } from "../domain/Errors.ts"
import { type AlertRecord, needsAlert } from "../domain/Radar.ts"
import {
  ALERT_OFF_ACTION,
  ALERT_ON_ACTION,
  alertMessage,
  alertStatusMessage,
  failureMessage,
  helpMessage,
  LANGUAGE_ACTION,
  languageMessage,
  MUTE_ACTION,
  mutedMessage,
  RADAR_ACTION,
  radarMessage,
  SCREEN_ACTION,
  screenMessage,
  TOKEN_ACTION,
  tokenMessage,
  tradeAlertMessage
} from "./messages.ts"
import { type RichMessage, TelegramApi, type Update } from "./TelegramApi.ts"
import { detectLanguage } from "../domain/Language.ts"
import { type Language, words } from "../domain/Words.ts"
import { currentLanguage, say, setLanguage, tell } from "../report/language.ts"
import { readOwnLabelFile } from "../wallets/Labels.ts"
import { loadOwnLabelsFrom } from "../wallets/ownLabels.ts"

/** Menyala saat bot mulai, kecuali TELEGRAM_ALERTS=false. Bisa diubah dari chat. */
export class AlertSwitch extends Context.Service<AlertSwitch, Ref.Ref<boolean>>()("tideonix/telegram/AlertSwitch") {
  static readonly layer = Layer.effect(
    AlertSwitch,
    Effect.flatMap(Config.Boolean("TELEGRAM_ALERTS").pipe(Config.withDefault(true)), Ref.make)
  )
}

/** Pilihan manual lewat /language; null berarti ikut bahasa akun Telegram. */
class LanguageChoice extends Context.Service<LanguageChoice, Ref.Ref<Language | null>>()("tideonix/telegram/LanguageChoice") {
  static readonly layer = Layer.effect(LanguageChoice, Ref.make<Language | null>(null))
}

const commands = () => [
  { command: "screen", description: say("Pool terbaik saat ini", "Best pools right now") },
  { command: "token", description: say("Laporan token atau pool: /token alamat", "Token or pool report: /token address") },
  { command: "radar", description: say("Pool yang sedang melonjak", "Pools that are spiking") },
  { command: "alert", description: say("Nyalakan atau matikan alert", "Turn alerts on or off") },
  { command: "language", description: say("Ganti bahasa", "Change language") },
  { command: "help", description: say("Cara pakai", "How to use") }
]

const screen = Effect.fnUntraced(function*(page: number) {
  const tideonix = yield* Tideonix
  return screenMessage(yield* tideonix.screen(DEFAULT_FILTER), page)
})

const radar = Effect.fnUntraced(function*(page: number) {
  const tideonix = yield* Tideonix
  return radarMessage(yield* tideonix.radar, page)
})

const switchAlerts = Effect.fnUntraced(function*(next: boolean) {
  yield* Ref.set(yield* AlertSwitch, next)
  return alertStatusMessage(next)
})

const switchLanguage = Effect.fnUntraced(function*(language: Language) {
  setLanguage(language)
  yield* Ref.set(yield* LanguageChoice, language)
  const telegram = yield* TelegramApi
  yield* telegram.setCommands(commands())
  return languageMessage()
})

const muteRule = Effect.fnUntraced(function*(mint: string) {
  const rule = (yield* ruleFile.read).find((rule) => rule.mint === mint)
  if (rule === undefined) {
    return yield* new UserInputError({ words: words("Alert token itu sudah dihapus.", "The alert for that token has already been deleted.") })
  }
  yield* ruleFile.save({ ...rule, isOn: false })
  return mutedMessage(rule.symbol)
})

const inspect = Effect.fnUntraced(function*(text: string) {
  const tideonix = yield* Tideonix
  return tokenMessage(yield* tideonix.inspect(yield* parseAddress(text)))
})

const replyTo = (request: string): Effect.Effect<RichMessage, SourceError | UserInputError, Tideonix | AlertSwitch | TelegramApi | LanguageChoice> => {
  // Di grup, Telegram menambahkan nama bot: "/screen@nama_bot".
  const [command = "", ...rest] = request.trim().split(/\s+/)
  switch (command.replace(/@.*$/, "")) {
    case "/start":
    case "/help":
      return Effect.succeed(helpMessage())
    case "/screen":
      return screen(0)
    case "/radar":
      return radar(0)
    case "/alert":
      return Effect.map(Effect.flatMap(AlertSwitch, Ref.get), alertStatusMessage)
    case "/language":
      return Effect.succeed(languageMessage())
    case `${LANGUAGE_ACTION}id`:
      return switchLanguage("id")
    case `${LANGUAGE_ACTION}en`:
      return switchLanguage("en")
    case ALERT_ON_ACTION:
      return switchAlerts(true)
    case ALERT_OFF_ACTION:
      return switchAlerts(false)
    case "/token":
      return inspect(rest.join(" "))
    default:
      if (request.startsWith(SCREEN_ACTION)) return screen(Number(request.slice(SCREEN_ACTION.length)) || 0)
      if (request.startsWith(MUTE_ACTION)) return muteRule(request.slice(MUTE_ACTION.length))
      if (request.startsWith(RADAR_ACTION)) return radar(Number(request.slice(RADAR_ACTION.length)) || 0)
      return inspect(request.startsWith(TOKEN_ACTION) ? request.slice(TOKEN_ACTION.length) : request)
  }
}

const respond = Effect.fn("telegram.respond")(function*(request: string) {
  const telegram = yield* TelegramApi
  // Indikator mengetik hilang setelah 5 detik, sedangkan laporan token bisa lebih lama.
  const typing = telegram.showTyping.pipe(Effect.ignore, Effect.repeat(Schedule.spaced("4 seconds")), Effect.andThen(Effect.never))
  const message = yield* replyTo(request).pipe(
    Effect.catch((error: SourceError | UserInputError) => Effect.succeed(failureMessage(tell(error.words)))),
    Effect.raceFirst(typing)
  )
  yield* telegram.send(message)
}, Effect.catch((error) => Effect.logError(tell(error.words))))

const requestFrom = ({ callback_query: callback, message }: Update, chatId: number): string | null => {
  if (callback !== undefined) return callback.message?.chat.id === chatId ? callback.data ?? null : null
  return message?.chat.id === chatId ? message.text ?? null : null
}

const telegramLanguage = (update: Update): Language | null => {
  const code = update.callback_query?.from?.language_code ?? update.message?.from?.language_code
  if (code === undefined || code.trim() === "") return null
  return detectLanguage([code])
}

const pollForever = Effect.gen(function*() {
  const telegram = yield* TelegramApi
  const choice = yield* LanguageChoice
  let offset = 0
  while (true) {
    const updates = yield* telegram.updates(offset).pipe(
      Effect.catch((error) =>
        Effect.logWarning(tell(error.words)).pipe(Effect.andThen(Effect.sleep("5 seconds")), Effect.as([]))
      )
    )
    for (const update of updates) {
      offset = update.update_id + 1
      const request = requestFrom(update, telegram.chatId)
      if (update.callback_query !== undefined) {
        yield* Effect.forkChild(Effect.ignore(telegram.answerCallback(update.callback_query.id)))
      }
      if (request !== null) {
        // Pengguna yang belum pernah memilih bahasa lewat /language mengikuti bahasa akun Telegram.
        if ((yield* Ref.get(choice)) === null) {
          const detected = telegramLanguage(update)
          if (detected !== null && detected !== currentLanguage()) {
            setLanguage(detected)
            yield* telegram.setCommands(commands()).pipe(
              Effect.catch((error) => Effect.logWarning(tell(error.words)))
            )
          }
        }
        yield* Effect.forkChild(respond(request))
      }
    }
  }
})

const MAX_ALERTS_PER_CHECK = 3

/** Pool yang belum sempat dikirim tidak dicatat, jadi mendapat giliran pada pengecekan berikutnya. */
const alertForever = Effect.fn("telegram.alerts")(function*(minutes: number) {
  const tideonix = yield* Tideonix
  const telegram = yield* TelegramApi
  const isOn = yield* AlertSwitch
  const sent = new Map<string, AlertRecord>()

  const check = Effect.gen(function*() {
    const { generatedAt: now, hits } = yield* tideonix.radar
    const fresh = hits.filter((hit) => needsAlert(hit, sent.get(hit.assessment.pool.address), now))
    for (const hit of fresh.slice(0, MAX_ALERTS_PER_CHECK)) {
      const { pool } = hit.assessment
      const report = yield* Effect.option(tideonix.inspect(pool.address))
      // Membaca laporan butuh beberapa detik, dan alert bisa dimatikan selama itu.
      if (!(yield* Ref.get(isOn))) return
      yield* telegram.send(alertMessage(hit, Option.getOrNull(report), now))
      sent.set(pool.address, { sentAt: now, kinds: new Set(hit.signals.map(({ kind }) => kind)) })
    }
  })

  yield* Ref.get(isOn).pipe(
    Effect.flatMap((on) => (on ? check : Effect.void)),
    Effect.catch((error) => Effect.logWarning(tell(error.words))),
    Effect.andThen(Effect.sleep(Duration.minutes(minutes))),
    Effect.forever
  )
})

const TRADE_CHECK_SECONDS = 10
const TRADE_CHECK_TIMEOUT = "20 seconds"

/** Aturannya dibaca ulang tiap kali, karena bisa diubah dari web kapan saja. */
export const makeTradeAlertCheck = (
  file: Pick<RuleFile, "read">,
  findTraders: FindTraders,
  findSupply: (mint: string) => Promise<number | null>
) => {
  const watch = makeTradeWatcher(findTraders)
  return Effect.gen(function*() {
    const telegram = yield* TelegramApi
    const isOn = yield* Ref.get(yield* AlertSwitch)
    // Tanpa aturan, pemantauan dimulai dari awal, jadi trade selama alert mati tidak menumpuk.
    const rules = isOn ? yield* file.read : []
    const alerts = yield* Effect.promise((signal) => watch(rules, signal)).pipe(
      Effect.timeoutOrElse({ duration: TRADE_CHECK_TIMEOUT, orElse: () => Effect.succeed([]) })
    )
    for (const [token, trades] of Map.groupBy(alerts, ({ mint }) => mint)) {
      const [first] = trades
      if (first !== undefined) {
        const supply = yield* Effect.promise(() => findSupply(token)).pipe(Effect.catch(() => Effect.succeed(null)))
        yield* telegram.send(tradeAlertMessage({ mint: token, symbol: first.symbol }, trades, supply)).pipe(
          Effect.catch((error) => Effect.logWarning(tell(error.words)))
        )
      }
    }
  })
}

const watchTradesForever = Effect.gen(function*() {
  const tideonix = yield* Tideonix
  const run = Effect.runPromiseWith(yield* Effect.context<never>())
  yield* makeTradeAlertCheck(
    ruleFile,
    (mint, signatures, signal) => run(tideonix.traders(mint as Address, signatures), { signal }),
    (mint) => run(tideonix.summary(mint as Address).pipe(
      Effect.map(({ token }) => (token !== null && token.priceUsd > 0 && token.marketCap > 0 ? token.marketCap / token.priceUsd : null)),
      Effect.catch(() => Effect.succeed(null))
    ))
  ).pipe(
    Effect.catch((error) => Effect.logWarning(tell(error.words))),
    Effect.andThen(Effect.sleep(Duration.seconds(TRADE_CHECK_SECONDS))),
    Effect.forever
  )
})

export const runTelegramBot = Effect.gen(function*() {
  loadOwnLabelsFrom(() => Effect.runPromise(readOwnLabelFile))
  const telegram = yield* TelegramApi
  const isOn = yield* AlertSwitch
  const minutes = Math.max(1, yield* Config.Int("TELEGRAM_ALERT_MINUTES").pipe(Config.withDefault(1)))
  yield* telegram.setCommands(commands())
  yield* Effect.logInfo(`Bot Telegram aktif. Alert ${(yield* Ref.get(isOn)) ? `dicek tiap ${minutes} menit` : "mati"}.`)
  yield* Effect.all([pollForever, alertForever(minutes), watchTradesForever], { concurrency: "unbounded", discard: true })
}).pipe(Effect.provide([TelegramApi.layer, AlertSwitch.layer, LanguageChoice.layer]))
