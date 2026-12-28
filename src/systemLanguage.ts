import { detectLanguage } from "./domain/Language.ts"
import type { Language } from "./domain/Words.ts"

/** Mendeteksi bahasa dari locale sistem (env Unix atau setting regional OS). */
export const detectSystemLanguage = (): Language => {
  const env = process.env
  const locale = env["LC_ALL"] || env["LC_MESSAGES"] || env["LANG"] || Intl.DateTimeFormat().resolvedOptions().locale
  return detectLanguage([locale])
}
