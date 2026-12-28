import { useEffect } from "react"

interface DocumentMeta {
  readonly title: string
  readonly description: string
  readonly robots?: string
}

const setMeta = (attribute: "name" | "property", key: string, content: string): void => {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`)
  if (element === null) {
    element = document.createElement("meta")
    element.setAttribute(attribute, key)
    document.head.append(element)
  }
  element.setAttribute("content", content)
}

const setCanonical = (): void => {
  const url = new URL(location.href)
  url.hash = ""
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (canonical === null) {
    canonical = document.createElement("link")
    canonical.rel = "canonical"
    document.head.append(canonical)
  }
  canonical.href = url.toString()
  setMeta("property", "og:url", url.toString())
}

/** Navigasi SPA tidak memuat ulang head dari server, jadi judul dan deskripsi ikut diperbarui di sini. */
export const useDocumentMeta = (meta: DocumentMeta | null): void => {
  const title = meta?.title ?? null
  const description = meta?.description ?? null
  const robots = meta?.robots ?? "index,follow"
  useEffect(() => {
    if (title === null || description === null) return
    document.title = title
    setMeta("name", "description", description)
    setMeta("name", "robots", robots)
    setMeta("property", "og:title", title)
    setMeta("property", "og:description", description)
    setMeta("name", "twitter:title", title)
    setMeta("name", "twitter:description", description)
    setCanonical()
  }, [description, robots, title])
}
