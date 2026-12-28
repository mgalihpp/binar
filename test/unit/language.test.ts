import { afterEach, expect, test } from "bun:test"
import { assessPool } from "../../src/domain/Assessment.ts"
import { detectLanguage, languageFromLocale } from "../../src/domain/Language.ts"
import { setLanguage } from "../../src/report/language.ts"
import { alertMessage, helpMessage, languageMessage, radarMessage, screenMessage } from "../../src/telegram/messages.ts"
import { words } from "../../src/domain/Words.ts"
import { capturedAt, pools } from "./fixtures.ts"

const HOUR = 3_600_000
const verification = { kind: "unavailable", reason: words("akun pool tidak terbaca", "pool account could not be read") } as const
const assessed = Object.values(pools).map((pool) => {
  const troubled = { ...pool, totalLps: 1, createdAt: capturedAt - 5 * HOUR, base: { ...pool.base, createdAt: capturedAt - 5 * HOUR, organicScore: 10 } }
  return assessPool({ pool: troubled, mints: [], verification, now: capturedAt })
})
const hits = assessed.map((assessment) => ({
  assessment,
  pulse: assessment.pool.day,
  signals: [{ kind: "volume-spike", ratio: 4 }, { kind: "lp-rush", ratio: 4 }] as const
}))

const messages = (): string => {
  const screen = { generatedAt: capturedAt, filter: { minTvl: 0, minVolume: 0 }, scanned: 3, matched: 3, pools: assessed }
  const all = [screenMessage(screen), radarMessage({ generatedAt: capturedAt, scanned: 3, hits }), helpMessage(), languageMessage()]
  return JSON.stringify([...all, ...hits.map((hit) => alertMessage(hit, null, capturedAt))])
}
const INDONESIAN = /\b(dari|yang|tidak|belum|umur|harga|alamat|skor|posisi|jam|hari|bulan|suplai|bobot|menit|sampai|dan|atau|saat|untuk|setoran|baru|hasil|nilai|alasan|sekarang)\b/gi

afterEach(() => setLanguage("id"))

test("mode Inggris tidak menyisakan teks Indonesia, dan sebaliknya tetap Indonesia", () => {
  expect(messages().match(INDONESIAN)?.length).toBeGreaterThan(100)
  setLanguage("en")
  expect(messages().match(INDONESIAN)).toBeNull()
})

test("bahasa dikenali otomatis dari locale yang didukung", () => {
  expect(languageFromLocale("id-ID")).toBe("id")
  expect(languageFromLocale("en-US")).toBe("en")
  expect(languageFromLocale("fr-FR")).toBeNull()
  expect(languageFromLocale(null)).toBeNull()
  expect(languageFromLocale("")).toBeNull()
  expect(detectLanguage(["fr-FR", "id-ID"])).toBe("id")
  expect(detectLanguage(["fr-FR", "en-GB"])).toBe("en")
  expect(detectLanguage(["fr-FR"])).toBe("en")
  expect(detectLanguage([])).toBe("id")
  expect(detectLanguage([undefined])).toBe("id")
})
