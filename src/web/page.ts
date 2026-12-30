import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Language } from "../domain/Words.ts"

export interface StaticAsset {
  readonly body: ArrayBuffer
  readonly gzip: Uint8Array<ArrayBuffer> | null
  readonly contentType: string
}

export interface BuiltClient {
  readonly template: string
  readonly assets: ReadonlyMap<string, StaticAsset>
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".js": "text/javascript;charset=utf-8",
  ".mjs": "text/javascript;charset=utf-8",
  ".css": "text/css;charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json;charset=utf-8",
  ".map": "application/json;charset=utf-8"
}

const COMPRESSIBLE_EXT = new Set([".js", ".mjs", ".css", ".svg", ".json", ".map"])

const contentTypeOf = (name: string): string => {
  const dot = name.lastIndexOf(".")
  return (dot === -1 ? undefined : CONTENT_TYPES[name.slice(dot).toLowerCase()]) ?? "application/octet-stream"
}

const isCompressible = (name: string): boolean => {
  const dot = name.lastIndexOf(".")
  return dot !== -1 && COMPRESSIBLE_EXT.has(name.slice(dot).toLowerCase())
}

/** Bun men-hash favicon.ico; Google dan browser mencari path tetap di root. */
export const withStableFavicon = (html: string): string =>
  html.replace(/<link rel="icon" href="[^"]*" sizes="any" \/>/, '<link rel="icon" href="/favicon.ico" sizes="any" />')

/**
 * Di produksi halaman dirakit sendiri supaya meta per rute bisa disisipkan.
 * Hasil build disimpan di memori, jadi tidak ada file yang perlu dibersihkan saat restart.
 */
export const buildClient = async (): Promise<BuiltClient> => {
  // Hasil Bun.build untuk HTML tetap ditulis ke outdir, jadi arahkan ke folder sementara lalu dibersihkan.
  const outdir = mkdtempSync(join(tmpdir(), "tideonix-build-"))
  try {
    const result = await Bun.build({
      entrypoints: [fileURLToPath(new URL("./ui/index.html", import.meta.url))],
      outdir,
      target: "browser",
      minify: true,
      publicPath: "/"
    })
    if (!result.success) throw new Error(result.logs.map((log) => String(log)).join("\n"))

    let template = ""
    const assets = new Map<string, StaticAsset>()
    for (const output of result.outputs) {
      const name = output.path.replaceAll("\\", "/").split("/").pop() ?? output.path
      if (name.endsWith(".html")) {
        template = await output.text()
        continue
      }
      const body = await output.arrayBuffer()
      assets.set(`/${name}`, {
        body,
        gzip: isCompressible(name) ? Bun.gzipSync(new Uint8Array(body)) : null,
        contentType: contentTypeOf(name)
      })
    }
    if (template === "") throw new Error("Build tidak menghasilkan index.html")
    return { template: withStableFavicon(template), assets }
  } finally {
    rmSync(outdir, { recursive: true, force: true })
  }
}

export interface RenderedHtml {
  readonly lang: Language
  readonly head: string
  readonly fallback: string
}

/** Mengganti blok SEO dan isi awal #root; React akan mengambil alih setelah skripnya jalan. */
export const renderHtml = (template: string, { fallback, head, lang }: RenderedHtml): string => {
  const withHead = /<!--\s*seo:start\s*-->[\s\S]*?<!--\s*seo:end\s*-->/.test(template)
    ? template.replace(/<!--\s*seo:start\s*-->[\s\S]*?<!--\s*seo:end\s*-->/, () => `<!-- seo:start -->\n    ${head}\n    <!-- seo:end -->`)
    : template.replace(/<\/head>/i, () => `    ${head}\n  </head>`)
  const withLang = withHead.replace(/<html\b[^>]*>/i, (tag) => tag.replace(/\blang="[^"]*"/i, `lang="${lang}"`).replace(/<html\b(?![^>]*\blang=)/i, `<html lang="${lang}"`))
  return withLang.replace(/<div id="root"\s*>\s*<\/div>/, () => `<div id="root">${fallback}</div>`)
}
