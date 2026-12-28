import { createElement, memo, type FunctionComponent, useSyncExternalStore } from "react"
import type { Language } from "../../domain/Words.ts"
import { detectLanguage } from "../../domain/Language.ts"
import { currentLanguage, say, setLanguage } from "../../report/language.ts"

const STORAGE_KEY = "tideonix.language"
const listeners = new Set<() => void>()

const apply = (language: Language): void => {
  setLanguage(language)
  document.documentElement.lang = language
}
const queryLanguage = new URLSearchParams(location.search).get("lang")
const storedLanguage = localStorage.getItem(STORAGE_KEY)
const browserLanguage = detectLanguage(
  navigator.languages.length > 0 ? navigator.languages : [navigator.language]
)
apply(
  queryLanguage === "en" || queryLanguage === "id"
    ? queryLanguage
    : storedLanguage === "en" || storedLanguage === "id" ? storedLanguage : browserLanguage
)

const choose = (language: Language): void => {
  apply(language)
  localStorage.setItem(STORAGE_KEY, language)
  const url = new URL(location.href)
  if (url.searchParams.has("lang")) {
    if (language === "id") url.searchParams.delete("lang")
    else url.searchParams.set("lang", language)
    history.replaceState(history.state, "", url)
  }
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Komponen yang menampilkan terjemahan perlu berlangganan meski dibungkus memo. */
export const useLanguage = (): Language =>
  useSyncExternalStore(subscribe, currentLanguage)

/** Memo tetap menahan perubahan props yang sama, sambil merespons pergantian bahasa. */
export const memoLocalized = <P extends object>(component: FunctionComponent<P>) =>
  memo(function Localized(props: P) {
    useLanguage()
    return createElement(component, props)
  })

export const LanguageSwitch = () => (
  <div className="language" role="group" aria-label={say("Bahasa", "Language")}>
    {(["id", "en"] as const).map((language) => (
      <button key={language} type="button" aria-label={language === "id" ? "Indonesia" : "English"} aria-pressed={currentLanguage() === language} onClick={() => choose(language)}>
        {language.toUpperCase()}
      </button>
    ))}
  </div>
)
