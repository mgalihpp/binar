/**
 * Isi laporan tanpa bentuk tampilan. CLI dan Telegram merender dokumen yang
 * sama, jadi informasinya selalu sama lengkap di keduanya.
 */
export type Tone = "good" | "bad" | "warn" | "muted"

export interface Text {
  readonly text: string
  readonly tone?: Tone
  readonly href?: string
}

/** Tampil ringkas, tetapi nilai utuhnya selalu bisa disalin. */
export interface Copyable {
  readonly copy: string
  readonly href?: string
}

export type Inline = Text | Copyable

export interface Column {
  readonly title: string
  readonly align: "left" | "right"
  /** Kolom tambahan disembunyikan di layar sempit; isinya harus ada di rincian. */
  readonly wideOnly?: boolean
}

export type Block =
  | { readonly kind: "text"; readonly content: Inline }
  | { readonly kind: "facts"; readonly facts: ReadonlyArray<readonly [label: string, value: Inline]> }
  | { readonly kind: "list"; readonly items: ReadonlyArray<Text> }
  | {
    readonly kind: "table"
    readonly columns: ReadonlyArray<Column>
    readonly rows: ReadonlyArray<ReadonlyArray<Inline>>
  }
  | {
    readonly kind: "section"
    readonly title: string
    readonly isOpen: boolean
    readonly blocks: ReadonlyArray<Block>
  }

export interface Action {
  readonly label: string
  readonly href: string
}

export interface Document {
  readonly title: Text
  readonly blocks: ReadonlyArray<Block>
  readonly links: ReadonlyArray<Action>
  readonly footnote: string
}

export const text = (content: string, tone?: Tone): Text => (tone === undefined ? { text: content } : { text: content, tone })
export const paragraph = (content: string, tone?: Tone): Block => ({ kind: "text", content: text(content, tone) })
export const section = (title: string, blocks: ReadonlyArray<Block>, isOpen = true): Block =>
  ({ kind: "section", title, isOpen, blocks })
