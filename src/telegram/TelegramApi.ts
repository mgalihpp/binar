import { Config, Context, Effect, Layer, Redacted, Schema } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import type { SourceError } from "../domain/Errors.ts"
import { requestJson } from "../http.ts"

const LONG_POLL_SECONDS = 25
const TIMEOUT_MS = 15_000

const Chat = Schema.Struct({ id: Schema.Number })
const Sender = Schema.Struct({ language_code: Schema.optional(Schema.String) })
const Update = Schema.Struct({
  update_id: Schema.Number,
  message: Schema.optional(Schema.Struct({ chat: Chat, from: Schema.optional(Sender), text: Schema.optional(Schema.String) })),
  callback_query: Schema.optional(Schema.Struct({
    id: Schema.String,
    from: Schema.optional(Sender),
    data: Schema.optional(Schema.String),
    message: Schema.optional(Schema.Struct({ chat: Chat }))
  }))
})
export type Update = typeof Update.Type

const Updates = Schema.Struct({ result: Schema.Array(Update) })
const Acknowledged = Schema.Struct({ ok: Schema.Literals([true]) })

export type Button =
  | { readonly text: string; readonly callback_data: string }
  | { readonly text: string; readonly url: string }

export interface RichMessage {
  readonly html: string
  readonly keyboard: ReadonlyArray<ReadonlyArray<Button>>
}

export class TelegramApi extends Context.Service<TelegramApi, {
  /** Satu-satunya chat yang dilayani. */
  readonly chatId: number
  readonly updates: (offset: number) => Effect.Effect<ReadonlyArray<Update>, SourceError>
  readonly send: (message: RichMessage) => Effect.Effect<void, SourceError>
  readonly showTyping: Effect.Effect<void, SourceError>
  readonly answerCallback: (id: string) => Effect.Effect<void, SourceError>
  readonly setCommands: (
    commands: ReadonlyArray<{ readonly command: string; readonly description: string }>
  ) => Effect.Effect<void, SourceError>
}>()("tideonix/telegram/TelegramApi") {
  static readonly layer = Layer.effect(
    TelegramApi,
    Effect.gen(function*() {
      const http = yield* HttpClient.HttpClient
      const token = yield* Config.Redacted("TELEGRAM_BOT_TOKEN")
      const chatId = yield* Config.Int("TELEGRAM_CHAT_ID")

      const call = <S extends Schema.ConstraintDecoder<unknown>>(
        method: string,
        body: unknown,
        schema: S,
        options: { readonly timeoutMs?: number; readonly isRepeatable?: boolean } = {}
      ) =>
        requestJson({
          source: "telegram",
          label: `Telegram ${method}`,
          request: HttpClientRequest.post(`https://api.telegram.org/bot${Redacted.value(token)}/${method}`).pipe(
            HttpClientRequest.bodyJsonUnsafe(body)
          ),
          schema,
          timeoutMs: options.timeoutMs ?? TIMEOUT_MS,
          isRepeatable: options.isRepeatable ?? true
        }).pipe(Effect.provideService(HttpClient.HttpClient, http))

      return TelegramApi.of({
        chatId,
        updates: (offset) =>
          call(
            "getUpdates",
            { offset, timeout: LONG_POLL_SECONDS, allowed_updates: ["message", "callback_query"] },
            Updates,
            { timeoutMs: (LONG_POLL_SECONDS + 10) * 1000 }
          ).pipe(Effect.map(({ result }) => result)),
        send: ({ html, keyboard }) =>
          call(
            "sendRichMessage",
            {
              chat_id: chatId,
              rich_message: { html, skip_entity_detection: true },
              reply_markup: { inline_keyboard: keyboard.filter((row) => row.length > 0) }
            },
            Acknowledged,
            { isRepeatable: false }
          ).pipe(Effect.asVoid),
        showTyping: call("sendChatAction", { chat_id: chatId, action: "typing" }, Acknowledged).pipe(Effect.asVoid),
        answerCallback: (id) => call("answerCallbackQuery", { callback_query_id: id }, Acknowledged).pipe(Effect.asVoid),
        setCommands: (commands) => call("setMyCommands", { commands }, Acknowledged).pipe(Effect.asVoid)
      })
    })
  ).pipe(Layer.provide(FetchHttpClient.layer))
}
