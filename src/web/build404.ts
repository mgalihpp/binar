import { copyFileSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { renderHtml, withStableFavicon } from "./page.ts"
import { headHtml, notFoundPage } from "./seo.ts"

const origin = process.env["PUBLIC_URL"]?.replace(/\/+$/, "") || "https://tideonix.fun"
const distDir = resolve(process.cwd(), "dist")
const indexPath = resolve(distDir, "index.html")
const template = withStableFavicon(readFileSync(indexPath, "utf8"))
writeFileSync(indexPath, template, "utf8")
const content = notFoundPage({ path: "", lang: "id", origin })
const html = renderHtml(template, {
  lang: content.meta.lang,
  head: headHtml(content.meta),
  fallback: content.fallback
})

writeFileSync(resolve(distDir, "404.html"), html, "utf8")

// Path tetap untuk Google dan browser; hasil bun build men-hash icon.svg.
copyFileSync(resolve(process.cwd(), "src/web/ui/favicon.ico"), resolve(distDir, "favicon.ico"))
copyFileSync(resolve(process.cwd(), "src/web/ui/icon.svg"), resolve(distDir, "icon.svg"))
