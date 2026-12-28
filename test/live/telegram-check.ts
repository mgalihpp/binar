/** Mengirim contoh tiap jenis pesan ke chat di .env dan mencetak alasan bila Telegram menolak. */
import { address } from "@solana/addresses"
import { Effect } from "effect"
import { Tideonix, DEFAULT_FILTER } from "../../src/app/Tideonix.ts"
import { alertMessage, radarMessage, screenMessage, tokenMessage } from "../../src/telegram/messages.ts"
import type { RichMessage } from "../../src/telegram/TelegramApi.ts"

const send = async (name: string, { html, keyboard }: RichMessage) => {
  const response = await fetch(`https://api.telegram.org/bot${process.env["TELEGRAM_BOT_TOKEN"]}/sendRichMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: process.env["TELEGRAM_CHAT_ID"],
      rich_message: { html, skip_entity_detection: true },
      reply_markup: { inline_keyboard: keyboard }
    })
  }).catch(() => null)
  const body = response === null ? null : await response.json() as { ok: boolean; description?: string; result?: unknown }
  const visible = html.replace(/<[^>]+>/g, "").length
  const rows = html.match(/<(tr|p|li|details|table|ul|h2|footer)\b/g)?.length
  const copies = JSON.stringify(body?.result ?? {}).match(/"copy_text"/g)?.length ?? 0
  console.log(name, body?.ok ?? "gagal terhubung", body?.description ?? "", { karakter: visible, blok: rows, tombolSalin: copies })
}

const { alert, radar, screen, token } = await Effect.runPromise(Effect.gen(function*() {
  const tideonix = yield* Tideonix
  const screen = yield* tideonix.screen(DEFAULT_FILTER)
  const radar = yield* tideonix.radar
  const token = yield* tideonix.inspect(address(process.argv[2] ?? "GFDABgMvJvuaMujpUbegrWRwU9uu3iy8wXAStCgLpump"))
  const hit = radar.hits[0]
  const report = hit === undefined ? null : yield* tideonix.inspect(hit.assessment.pool.base.address)
  return { screen, radar, token, alert: hit === undefined ? null : alertMessage(hit, report, radar.generatedAt) }
}).pipe(Effect.provide(Tideonix.layer)))

await send("screen", screenMessage(screen))
if (process.argv[3] !== "screen") {
  await send("token", tokenMessage(token))
  await send("radar", radarMessage(radar))
  if (alert !== null) await send("alert", alert)
}
