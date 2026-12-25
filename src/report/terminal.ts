import { ICON } from "./icons.ts"
import type { Block, Column, Document, Inline, Text, Tone } from "./Document.ts"
import { shortAddress } from "./format.ts"

export interface TerminalOptions {
  readonly width: number
  readonly hasColor: boolean
}

const ESC = "\u001b"
const CODES: Record<Tone | "bold", string> = { good: "32", bad: "31", warn: "33", muted: "90", bold: "1" }
const MARK: Record<Tone, string> = { good: "🟢", bad: "🔴", warn: "🟡", muted: "-" }

/** Karakter kontrol pada nama token bisa mengubah isi terminal, jadi dibuang. */
const clean = (value: string): string => value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")

const stringWidth = (value: string): number => Bun.stringWidth(value)

const wrap = (value: string, width: number): ReadonlyArray<string> => {
  const lines: Array<string> = []
  let line = ""
  for (const word of value.split(" ")) {
    const next = line === "" ? word : `${line} ${word}`
    if (line !== "" && stringWidth(next) > width) {
      lines.push(line)
      line = word
    } else line = next
  }
  return [...lines, line]
}

const GAP = "  "

export const toTerminal = (document: Document, { hasColor, width }: TerminalOptions): string => {
  const paint = (value: string, code: Tone | "bold" | undefined): string =>
    hasColor && code !== undefined ? `${ESC}[${CODES[code]}m${value}${ESC}[0m` : value
  const link = (value: string, href: string | undefined): string =>
    hasColor && href !== undefined ? `${ESC}]8;;${href}${ESC}\\${value}${ESC}]8;;${ESC}\\` : value

  const plain = (content: Inline, isShort: boolean): string =>
    clean("copy" in content ? (isShort ? shortAddress(content.copy) : content.copy) : content.text)
  const paintInline = (content: Inline, value: string): string =>
    link(paint(value, "copy" in content ? undefined : content.tone), content.href)

  const pad = (content: Inline, value: string, size: number, align: Column["align"]): string => {
    const space = " ".repeat(Math.max(0, size - stringWidth(value)))
    const painted = paintInline(content, value)
    return align === "right" ? space + painted : painted + space
  }

  const paragraph = (content: Text, indent: string, mark: string): ReadonlyArray<string> =>
    wrap(clean(content.text), width - indent.length - stringWidth(mark)).map((line, i) =>
      indent + (i === 0 ? paint(mark, content.tone) : " ".repeat(stringWidth(mark))) + paintInline(content, line)
    )

  const facts = (entries: Extract<Block, { kind: "facts" }>["facts"], indent: string): ReadonlyArray<string> => {
    const labelWidth = Math.max(...entries.map(([label]) => stringWidth(label)))
    return entries.map(([label, value]) => `${indent}${paint(label + " ".repeat(labelWidth - stringWidth(label)), "muted")}${GAP}${paintInline(value, plain(value, false))}`)
  }

  const table = ({ columns, rows }: Extract<Block, { kind: "table" }>, indent: string): ReadonlyArray<string> => {
    const layout = (isShort: boolean, isNarrow: boolean) => {
      const visible = columns.flatMap((column, i) => (isNarrow && column.wideOnly === true ? [] : [{ column, i }]))
      const sizes = visible.map(({ column, i }) =>
        Math.max(stringWidth(column.title), ...rows.map((row) => stringWidth(plain(row[i] ?? { text: "" }, isShort))))
      )
      return { visible, sizes, isShort, total: indent.length + sizes.reduce((sum, size) => sum + size + GAP.length, -GAP.length) }
    }
    // Alamat utuh diutamakan. Bila tidak muat, alamat ditulis ringkas lalu diulang utuh di bawah barisnya.
    const { isShort, sizes, visible } = [layout(false, false), layout(true, false)].find(({ total }) => total <= width) ??
      layout(true, true)
    const header = visible.map(({ column }, n) =>
      pad({ text: "", tone: "muted" }, column.title, sizes[n] ?? 0, column.align)
    )
    return [
      indent + header.join(GAP).trimEnd(),
      indent + paint("─".repeat(Math.min(width - indent.length, sizes.reduce((sum, size) => sum + size + GAP.length, -GAP.length))), "muted"),
      ...rows.flatMap((row) => {
        const cells = visible.map(({ column, i }, n) => {
          const content = row[i] ?? { text: "" }
          return pad(content, plain(content, isShort), sizes[n] ?? 0, column.align)
        })
        const addresses = isShort ? row.flatMap((content) => ("copy" in content ? [content.copy] : [])) : []
        return [
          indent + cells.join(GAP).trimEnd(),
          ...addresses.map((address) => `${indent}${GAP}${paint(address, "muted")}`)
        ]
      })
    ]
  }

  const render = (content: Block, depth: number): ReadonlyArray<string> => {
    const indent = GAP.repeat(depth)
    switch (content.kind) {
      case "text":
        return "copy" in content.content
          ? [indent + paintInline(content.content, plain(content.content, false))]
          : paragraph(content.content, indent, "")
      case "list":
        return content.items.flatMap((item) => paragraph(item, indent, `${MARK[item.tone ?? "muted"]} `))
      case "facts":
        return facts(content.facts, indent)
      case "table":
        return table(content, indent)
      case "section":
        return ["", indent + paint(clean(content.title), "bold"), ...content.blocks.flatMap((child) => render(child, depth + 1))]
    }
  }

  return [
    "",
    paint(clean(document.title.text), "bold"),
    ...document.blocks.flatMap((content) => render(content, 0)),
    ...(document.links.length === 0
      ? []
      : ["", paint(`${ICON.links} Tautan`, "bold"), ...facts(document.links.map(({ href, label }) => [label, { text: href, href }]), GAP)]),
    "",
    ...paragraph({ text: document.footnote, tone: "muted" }, "", ""),
    ""
  ].join("\n")
}
