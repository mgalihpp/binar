/**
 * Jupiter menghitung permintaan per alamat IP dan memblokir semuanya sekaligus bila kelebihan.
 * Terukur: 3 per detik aman terus-menerus, lonjakan 26 dalam 3 detik diblokir.
 */
const WINDOW_MS = 10_000
const MAX_IN_WINDOW = 30
/** Pekerjaan latar menyisakan tempat untuk daftar trade. */
const MAX_BACKGROUND_IN_WINDOW = 24
const BACKGROUND_GAP_MS = 300
const BLOCKED_MS = 5_000
const BACKGROUND_BLOCKED_MS = 15_000
const RECHECK_MS = 100

export type Priority = "shown" | "background"

export const makePace = (now: () => number = Date.now) => {
  let sent: ReadonlyArray<number> = []
  let blockedAt = -Infinity
  return {
    /** Mengambil giliran bila ada tempat. */
    take: (priority: Priority): boolean => {
      const at = now()
      sent = sent.filter((time) => at - time < WINDOW_MS)
      const isBackground = priority === "background"
      if (at - blockedAt < (isBackground ? BACKGROUND_BLOCKED_MS : BLOCKED_MS)) return false
      if (sent.length >= (isBackground ? MAX_BACKGROUND_IN_WINDOW : MAX_IN_WINDOW)) return false
      if (isBackground && at - (sent.at(-1) ?? -Infinity) < BACKGROUND_GAP_MS) return false
      sent = [...sent, at]
      return true
    },
    block: (): void => {
      blockedAt = now()
    },
    reset: (): void => {
      sent = []
      blockedAt = -Infinity
    }
  }
}

export const jupiterPace = makePace()

export const waitForTurn = async (priority: Priority, signal: AbortSignal): Promise<void> => {
  signal.throwIfAborted()
  while (!jupiterPace.take(priority)) {
    await new Promise((resolve) => setTimeout(resolve, RECHECK_MS))
    signal.throwIfAborted()
  }
}
