export type Language = "id" | "en"

/** Teks dalam semua bahasa. Data yang disimpan dan dikirim memakai ini, dan bahasanya baru dipilih saat ditampilkan. */
export type Words = Readonly<Record<Language, string>>

export const words = (id: string, en: string): Words => ({ id, en })
