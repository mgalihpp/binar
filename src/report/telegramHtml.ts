import type { Block, Column, Document, Inline, Tone } from "./Document.ts"
import { shortAddress } from "./format.ts"
import { ICON } from "./icons.ts"

/** Nama token dibuat orang asing, jadi semua teks wajib di-escape. */
export const escapeHtml = (value: string): string =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

const MARK: Record<Tone, string> = { good: "🟢 ", bad: "🔴 ", warn: "🟡 ", muted: "" }

/** Teks `code` disalin utuh saat diketuk; tombolnya menampilkan versi ringkas. */
const inline = (content: Inline, withMark = false): string => {
  if ("copy" in content) {
    return `<tg-button type="copy_text" text="${escapeHtml(content.copy)}">${escapeHtml(shortAddress(content.copy))}</tg-button>`
  }
  const mark = withMark && content.tone !== undefined ? MARK[content.tone] : ""
  const label = escapeHtml(content.text)
  return `${mark}${content.href === undefined ? label : `<a href="${escapeHtml(content.href)}">${label}</a>`}`
}

const cell = (content: string, tag: "td" | "th", { align }: Pick<Column, "align">): string =>
  `<${tag} align="${align}">${content}</${tag}>`

const LEFT = { align: "left" } as const
const RIGHT = { align: "right" } as const

const block = (content: Block): string => {
  switch (content.kind) {
    case "text":
      return `<p>${inline(content.content)}</p>`
    case "list":
      return content.items.length === 0 ? "" : `<ul>${content.items.map((item) => `<li>${inline(item, true)}</li>`).join("")}</ul>`
    case "facts":
      return `<table striped compact>${
        content.facts.map(([label, value]) => `<tr>${cell(escapeHtml(label), "td", LEFT)}${cell(inline(value), "td", RIGHT)}</tr>`).join("")
      }</table>`
    case "table": {
      const visible = content.columns.flatMap((column, i) => (column.wideOnly === true ? [] : [{ column, i }]))
      const header = visible.map(({ column }) => cell(escapeHtml(column.title), "th", column)).join("")
      const rows = content.rows.map((row) =>
        `<tr>${visible.map(({ column, i }) => cell(inline(row[i] ?? { text: "" }), "td", column)).join("")}</tr>`
      )
      return `<table striped compact><tr>${header}</tr>${rows.join("")}</table>`
    }
    case "section":
      return `<details${content.isOpen ? " open" : ""}><summary><b>${escapeHtml(content.title)}</b></summary>${
        content.blocks.map(block).join("")
      }</details>`
  }
}

export const toTelegramHtml = ({ blocks, footnote, links, title }: Document): string =>
  [
    `<h2>${inline(title)}</h2>`,
    ...blocks.map(block),
    links.length === 0 ? "" : `<p>${ICON.links} ${links.map(({ href, label }) => inline({ text: label, href })).join(" | ")}</p>`,
    `<footer>${escapeHtml(footnote)}</footer>`
  ].join("")
