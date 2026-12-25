import type { Language, Words } from "../domain/Words.ts"

/** Satu proses atau satu tab browser melayani satu orang, jadi bahasanya cukup satu. */
let current: Language = "id"

export const currentLanguage = (): Language => current
export const setLanguage = (language: Language): void => {
  current = language
}

export const tell = (text: Words): string => text[current]

/** Dipanggil saat menampilkan, bukan di konstanta modul, supaya mengikuti pergantian bahasa. */
export const say = (id: string, en: string): string => (current === "id" ? id : en)
