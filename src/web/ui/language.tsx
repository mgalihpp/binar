import { useSyncExternalStore } from "react"
import type { Language } from "../../domain/Words.ts"
import { currentLanguage, say, setLanguage } from "../../report/language.ts"

const STORAGE_KEY = "binar.language"
const listeners = new Set<() => void>()

const apply = (language: Language): void => {
  setLanguage(language)
  document.documentElement.lang = language
}
apply(localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "id")

const choose = (language: Language): void => {
  apply(language)
  localStorage.setItem(STORAGE_KEY, language)
  for (const listener of listeners) listener()
}

/** Cukup dipanggil di App: seluruh halaman dirender ulang dari sana. */
export const useLanguage = (): Language =>
  useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }, currentLanguage)

export const LanguageSwitch = () => (
  <div className="language" role="group" aria-label={say("Bahasa", "Language")}>
    {(["id", "en"] as const).map((language) => (
      <button key={language} type="button" aria-label={language === "id" ? "Indonesia" : "English"} aria-pressed={currentLanguage() === language} onClick={() => choose(language)}>
        {language.toUpperCase()}
      </button>
    ))}
  </div>
)
