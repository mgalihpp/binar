import { Effect, Schedule, Schema } from "effect"
import { HttpClient, type HttpClientRequest } from "effect/http"
import { SourceError } from "./domain/Errors.ts"
import { words } from "./domain/Words.ts"

interface JsonRequest<S extends Schema.ConstraintDecoder<unknown>> {
  readonly source: SourceError["source"]
  readonly label: string
  readonly request: HttpClientRequest.HttpClientRequest
  readonly schema: S
  readonly timeoutMs: number
  /** Matikan untuk permintaan yang tidak boleh terkirim dua kali, misalnya mengirim pesan. */
  readonly isRepeatable?: boolean
  readonly retries?: number
}

export const retryPolicy = (isRepeatable = true, times = 3) => Schedule.exponential("600 millis").pipe(
  Schedule.jittered,
  Schedule.upTo({ times }),
  Schedule.setInputType<SourceError>(),
  Schedule.while(({ input }) => 
    input.reason === "rate-limited" || (isRepeatable && input.reason === "unavailable")
  )
)

/**
 * Satu-satunya pintu keluar HTTP. Penyebab asli sengaja tidak diteruskan karena
 * error HttpClient memuat URL lengkap.
 */
export const requestJson = Effect.fnUntraced(function*<S extends Schema.ConstraintDecoder<unknown>>(
  { isRepeatable = true, label, request, retries, schema, source, timeoutMs }: JsonRequest<S>
) {
  const client = yield* HttpClient.HttpClient
  const fail = (reason: SourceError["reason"], id: string, en: string) =>
    new SourceError({ source, reason, words: words(`${label}: ${id}`, `${label}: ${en}`) })

  const attempt = Effect.gen(function*() {
    const response = yield* client.execute(request).pipe(
      Effect.mapError(() => fail("unavailable", "tidak bisa dihubungi", "can't be reached"))
    )
    if (response.status === 429) return yield* fail("rate-limited", "terlalu banyak permintaan, coba lagi sebentar lagi", "too many requests, try again shortly")
    if (response.status >= 500) return yield* fail("unavailable", `servernya sedang bermasalah (${response.status})`, `server error (${response.status})`)
    if (response.status >= 400) return yield* fail("rejected", `permintaan ditolak (${response.status})`, `request rejected (${response.status})`)
    return yield* response.json.pipe(Effect.mapError(() => fail("invalid-data", "jawabannya tidak bisa dibaca (bukan JSON)", "couldn't read the response (not JSON)")))
  }).pipe(
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () => Effect.fail(fail("unavailable", "terlalu lama tidak menjawab", "took too long to respond"))
    }),
    Effect.retry(retryPolicy(isRepeatable, retries))
  )

  const body = yield* attempt
  return yield* Schema.decodeUnknownEffect(schema)(body).pipe(
    Effect.mapError((error) => {
      const detail = String(error.message).slice(0, 300)
      return fail("invalid-data", `format data berubah. ${detail}`, `data format changed. ${detail}`)
    })
  )
})
