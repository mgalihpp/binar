/** Di Vercel tidak ada file yang bertahan. 204 memberi tahu web untuk menyimpan aturan alert di browser. */
export const GET = (): Response => new Response(null, { status: 204 })
