import type { RadarHit, RadarResult } from "../domain/Radar.ts"
import type { ScreenResult, TokenReport } from "../domain/Report.ts"
import type { TradeAlert } from "../domain/TradeAlert.ts"
import { elapsed, usd } from "../report/format.ts"
import { ICON } from "../report/icons.ts"
import { accountUrl, poolUrl, transactionUrl, xUrl } from "../report/links.ts"
import { poolTitle, stepLabel } from "../report/summary.ts"
import { alertDocument, radarDocument } from "../report/radarDocument.ts"
import { screenDocument } from "../report/screenDocument.ts"
import { escapeHtml, toTelegramHtml } from "../report/telegramHtml.ts"
import { tokenDocument } from "../report/tokenDocument.ts"
import { groupLabel, KIND_LABELS, sideLabel, traderName } from "../report/trades.ts"
import type { Button, RichMessage } from "./TelegramApi.ts"
import { say } from "../report/language.ts"

/**
 * Telegram memotong diam-diam pesan di atas 500 blok, dan rincian satu pool
 * memakai sekitar 80 blok.
 */
const POOLS_PER_MESSAGE = 5
const BUTTONS_PER_ROW = 2

/** Diikuti nomor halaman, mulai dari 0. */
export const SCREEN_ACTION = "screen:"
export const RADAR_ACTION = "radar:"
/** Diikuti kode bahasa. */
export const LANGUAGE_ACTION = "language:"
export const ALERT_ON_ACTION = "alert:on"
export const ALERT_OFF_ACTION = "alert:off"
/** Diikuti alamat token. Hanya mematikan alert trade token itu. */
export const MUTE_ACTION = "mute:"
/** callback_data maksimal 64 byte: awalan ini ditambah alamat 44 karakter. */
export const TOKEN_ACTION = "token:"

const refreshScreen = (): Button => ({ text: `${ICON.screen} ${say("Screening terbaru", "Latest screening")}`, callback_data: `${SCREEN_ACTION}0` })
const refreshRadar: Button = { text: `${ICON.radar} Radar`, callback_data: `${RADAR_ACTION}0` }

const inRows = (buttons: ReadonlyArray<Button>): ReadonlyArray<ReadonlyArray<Button>> =>
  Array.from({ length: Math.ceil(buttons.length / BUTTONS_PER_ROW) }, (_, i) =>
    buttons.slice(i * BUTTONS_PER_ROW, (i + 1) * BUTTONS_PER_ROW)
  )

const pageButtons = (action: string, page: number, total: number): ReadonlyArray<Button> => [
  ...(page > 0 ? [{ text: `⬅ ${say("Sebelumnya", "Previous")}`, callback_data: `${action}${page - 1}` }] : []),
  ...((page + 1) * POOLS_PER_MESSAGE < total ? [{ text: `${say("Berikutnya", "Next")} ➡`, callback_data: `${action}${page + 1}` }] : [])
]

export const screenMessage = (result: ScreenResult, page = 0): RichMessage => {
  const offset = page * POOLS_PER_MESSAGE
  const shown = result.pools.slice(offset, offset + POOLS_PER_MESSAGE)
  return {
    html: toTelegramHtml(screenDocument(result, { limit: POOLS_PER_MESSAGE, offset, showsDetail: true })),
    keyboard: [
      ...inRows(shown.map(({ pool }) => ({ text: `${ICON.token} ${poolTitle(pool)} ${stepLabel(pool).toLowerCase()}`, callback_data: `${TOKEN_ACTION}${pool.address}` }))),
      pageButtons(SCREEN_ACTION, page, result.pools.length),
      [refreshScreen(), refreshRadar]
    ]
  }
}

export const tokenMessage = (report: TokenReport): RichMessage => {
  const { focus } = report
  // Pool terbaik bisa berganti, jadi hanya pool yang memang dipilih yang dikunci saat diperbarui.
  const address = focus === null || focus.pool.address === report.pools[0]?.pool.address ? report.mint : focus.pool.address
  return {
    html: toTelegramHtml(tokenDocument(report)),
    keyboard: [
      ...(focus === null ? [] : [[{ text: `${ICON.pool} ${say("Buka pool di Meteora", "Open pool on Meteora")}`, url: poolUrl(focus.pool) }]]),
      [{ text: `${ICON.refresh} ${say("Perbarui", "Refresh")}`, callback_data: `${TOKEN_ACTION}${address}` }, refreshScreen()]
    ]
  }
}

export const radarMessage = (result: RadarResult, page = 0): RichMessage => {
  const offset = page * POOLS_PER_MESSAGE
  const hits = result.hits.slice(offset, offset + POOLS_PER_MESSAGE)
  return {
    html: toTelegramHtml(radarDocument(result, { limit: POOLS_PER_MESSAGE, offset })),
    keyboard: [
      ...inRows(hits.map(({ assessment: { pool } }) => ({
        text: `${ICON.token} ${say("Cek", "Check")} ${poolTitle(pool)}`,
        callback_data: `${TOKEN_ACTION}${pool.address}`
      }))),
      pageButtons(RADAR_ACTION, page, result.hits.length),
      [{ ...refreshRadar, text: `${ICON.refresh} ${say("Perbarui radar", "Refresh radar")}` }, refreshScreen()]
    ]
  }
}

export const alertMessage = (hit: RadarHit, report: TokenReport | null, now: number): RichMessage => {
  const { pool } = hit.assessment
  return {
    html: toTelegramHtml(alertDocument(hit, report, now)),
    keyboard: [
      [{ text: `${ICON.pool} ${say("Buka pool di Meteora", "Open pool on Meteora")}`, url: poolUrl(pool) }],
      [
        { text: `${ICON.token} ${say("Cek token", "Check token")}`, callback_data: `${TOKEN_ACTION}${pool.address}` },
        { text: `${ICON.alertOff} ${say("Matikan alert", "Turn off alerts")}`, callback_data: ALERT_OFF_ACTION }
      ]
    ]
  }
}

const MAX_TRADES_PER_MESSAGE = 5

/** Semua trade dalam satu pesan berasal dari token yang sama. */
export const tradeAlertMessage = ({ mint, symbol }: Pick<TradeAlert, "mint" | "symbol">, alerts: ReadonlyArray<TradeAlert>, now: number): RichMessage => {
  const rows = alerts.slice(0, MAX_TRADES_PER_MESSAGE).map(({ trade: { side, signature, tradedAt, trader, valueUsd } }) => {
    const profile = trader.twitter === null ? accountUrl(trader.address) : xUrl(trader.twitter)
    const kinds = trader.kinds.length === 0 ? groupLabel("regular") : trader.kinds.map((kind) => KIND_LABELS[kind]()).join(", ")
    return `<p>${side === "buy" ? "🟢" : "🔴"} <b>${sideLabel(side)} <a href="${transactionUrl(signature)}">${usd(valueUsd)}</a> ${escapeHtml(symbol)}</b></p><p><a href="${escapeHtml(profile)}">${escapeHtml(traderName(trader))}</a>, ${kinds}, ${elapsed(tradedAt, now)}</p>`
  })
  const hidden = alerts.length - rows.length
  return {
    html: rows.join("") + (hidden > 0 ? `<p>${say(`Dan ${hidden} trade lain.`, `And ${hidden} more trades.`)}</p>` : ""),
    keyboard: [[
      { text: `${ICON.token} ${say("Cek token", "Check token")}`, callback_data: `${TOKEN_ACTION}${mint}` },
      { text: `${ICON.alertOff} ${say("Matikan alert ini", "Turn off this alert")}`, callback_data: `${MUTE_ACTION}${mint}` }
    ]]
  }
}

export const mutedMessage = (symbol: string): RichMessage => ({
  html: `<p>🔕 ${say(`Alert <b>${escapeHtml(symbol)}</b> dimatikan. Nyalakan lagi lewat menu alert di web.`, `Alerts for <b>${escapeHtml(symbol)}</b> are off. Turn them back on from the alert menu on the web.`)}</p>`,
  keyboard: []
})

export const alertStatusMessage = (isOn: boolean): RichMessage => ({
  html: isOn
    ? say(
      "<p>🔔 <b>Alert aktif.</b> Kamu dapat pesan kalau ada volume yang melonjak, banyak yang buka LP, atau pool baru yang langsung ramai. Pool yang dinilai Hindari tidak dikirim. Alert beli dan jual per token diatur di web.</p>",
      "<p>🔔 <b>Alerts are on.</b> You'll get a message when volume spikes, lots of people open LP positions, or a new pool gets busy. Pools rated Avoid aren't sent. Buy and sell alerts for each token are set up on the web.</p>"
    )
    : say(
      "<p>🔕 <b>Alert mati.</b> Kamu tetap bisa cek /radar kapan saja.</p>",
      "<p>🔕 <b>Alerts are off.</b> You can still check /radar any time.</p>"
    ),
  keyboard: [[isOn
    ? { text: `${ICON.alertOff} ${say("Matikan alert", "Turn off alerts")}`, callback_data: ALERT_OFF_ACTION }
    : { text: `${ICON.alertOn} ${say("Nyalakan alert", "Turn on alerts")}`, callback_data: ALERT_ON_ACTION }]]
})

export const helpMessage = (): RichMessage => ({
  html: say(
    "<h2>💧 Binar</h2><p>Cari dan cek pool Meteora DLMM sebelum buka LP. Datanya dari API resmi Meteora dan dicek ulang ke Solana.</p>" +
      "<ul><li>🪙 Tempel alamat atau tautan token maupun pool untuk melihat laporan lengkapnya: KOL, smart LP, whale, keamanan, dan pool terbaik.</li>" +
      "<li>🔎 /screen menampilkan pool terbaik saat ini.</li>" +
      "<li>📡 /radar menampilkan pool yang volume atau jumlah LP-nya melonjak.</li>" +
      "<li>🔔 /alert menyalakan atau mematikan alert.</li>" +
      "<li>🌐 /language mengganti bahasa.</li></ul><p>Ketuk alamat yang disingkat untuk menyalin alamat lengkapnya.</p>",
    "<h2>💧 Binar</h2><p>Find and check Meteora DLMM pools before you open an LP position. Data comes from Meteora's official API and is double-checked on Solana.</p>" +
      "<ul><li>🪙 Paste a token address, pool address, or link for a full report: KOLs, smart LPs, whales, safety, and the best pool.</li>" +
      "<li>🔎 /screen shows the best pools right now.</li>" +
      "<li>📡 /radar shows pools with a spike in volume or LPs.</li>" +
      "<li>🔔 /alert turns alerts on or off.</li>" +
      "<li>🌐 /language changes the language.</li></ul><p>Tap a shortened address to copy it in full.</p>"
  ),
  keyboard: [[refreshScreen(), refreshRadar]]
})

export const languageMessage = (): RichMessage => ({
  html: `<p>🌐 ${say("Bahasa sekarang: <b>Indonesia</b>.", "Current language: <b>English</b>.")}</p>`,
  keyboard: [[
    { text: "Indonesia", callback_data: `${LANGUAGE_ACTION}id` },
    { text: "English", callback_data: `${LANGUAGE_ACTION}en` }
  ]]
})

export const failureMessage = (message: string): RichMessage => ({
  html: `<p>🟡 ${escapeHtml(message)}</p>`,
  keyboard: []
})
