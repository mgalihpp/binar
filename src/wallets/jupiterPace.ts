/**
 * Jupiter menghitung permintaan per alamat IP dan memblokir semuanya sekaligus bila kelebihan.
 * Terukur: 3 per detik aman terus-menerus, dan 15 sekaligus disusul 4 per detik baru ditolak
 * setelah 33 detik. Lonjakan 26 dalam 3 detik diblokir.
 */
const WINDOWS_MS = [3_000, 10_000, 30_000] as const
const LONGEST_MS = 30_000
const BLOCKED_MS = 5_000
const BACKGROUND_BLOCKED_MS = 15_000
const RECHECK_MS = 100

/** "later" mengalah pada "background", misalnya riwayat lama yang tidak boleh menahan total aset. */
export type Priority = "shown" | "background" | "later"

/** Paling banyak permintaan di tiap jendela WINDOWS_MS. Yang kurang penting berhenti lebih dulu, supaya selalu ada sisa. */
const LIMITS: Record<Priority, readonly [number, number, number]> = {
  shown: [Infinity, 45, 90],
  background: [16, 40, 78],
  later: [12, 25, 54]
}

export const makePace = (now: () => number = Date.now) => {
  let sent: ReadonlyArray<number> = []
  let blockedAt = -Infinity
  return {
    /** Mengambil giliran bila ada tempat. */
    take: (priority: Priority): boolean => {
      const at = now()
      sent = sent.filter((time) => at - time < LONGEST_MS)
      if (at - blockedAt < (priority === "shown" ? BLOCKED_MS : BACKGROUND_BLOCKED_MS)) return false
      if (WINDOWS_MS.some((ms, i) => sent.filter((time) => at - time < ms).length >= (LIMITS[priority][i] ?? 0))) return false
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
