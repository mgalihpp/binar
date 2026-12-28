import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { renderHtml } from "./page.ts"
import { headHtml, notFoundPage } from "./seo.ts"

const origin = process.env["PUBLIC_URL"]?.replace(/\/+$/, "") || "https://tideonix.fun"
const distDir = resolve(process.cwd(), "dist")
const template = readFileSync(resolve(distDir, "index.html"), "utf8")
const content = notFoundPage({ path: "", lang: "id", origin })
const html = renderHtml(template, {
  lang: content.meta.lang,
  head: headHtml(content.meta),
  fallback: content.fallback
})

writeFileSync(resolve(distDir, "404.html"), html, "utf8")
