import type { Language } from "./Words.ts"

const baseOf = (locale: string): string => locale.trim().toLowerCase().split(/[-_]/, 1)[0] ?? ""

/** Mengenali locale yang didukung; locale lain dianggap null. */
export const languageFromLocale = (locale: string | null | undefined): Language | null => {
  if (locale === null || locale === undefined) return null
  switch (baseOf(locale)) {
    case "id": return "id"
    case "en": return "en"
    default: return null
  }
}

/**
 * Memilih bahasa pertama yang dikenali dari daftar locale (mis. Accept-Language atau
 * navigator.languages). Bila tidak ada yang cocok, pakai `fallback`.
 */
export const detectLanguage = (
  locales: ReadonlyArray<string | null | undefined>,
  fallback: Language = "id"
): Language => {
  for (const locale of locales) {
    const language = languageFromLocale(locale)
    if (language !== null) return language
  }
  const hasLocale = locales.some((locale) => locale !== null && locale !== undefined && locale.trim() !== "")
  return hasLocale ? "en" : fallback
}
