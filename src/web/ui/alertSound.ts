import type { Trade } from "../../domain/Trade.ts"
import { type Words, words } from "../../domain/Words.ts"

type Note = readonly [frequency: number, startsAt: number, seconds: number]
interface Tone {
  readonly name: Words
  readonly wave: OscillatorType
  readonly notes: ReadonlyArray<Note>
}

/** Dibuat langsung oleh browser, jadi tidak ada file suara yang perlu diunduh. */
const TONES = {
  ding: { name: words("Ding", "Ding"), wave: "sine", notes: [[1175, 0, .5]] },
  coin: { name: words("Koin", "Coin"), wave: "square", notes: [[988, 0, .08], [1319, .08, .35]] },
  bell: { name: words("Lonceng", "Bell"), wave: "triangle", notes: [[784, 0, .9], [1568, 0, .5], [2352, 0, .25]] },
  up: { name: words("Nada naik", "Rising"), wave: "sine", notes: [[523, 0, .14], [659, .12, .14], [784, .24, .3]] },
  down: { name: words("Nada turun", "Falling"), wave: "sine", notes: [[784, 0, .14], [622, .12, .14], [466, .24, .35]] },
  alarm: { name: words("Alarm", "Alarm"), wave: "sawtooth", notes: [[880, 0, .14], [660, .18, .14], [880, .36, .14], [660, .54, .14]] }
} as const satisfies Record<string, Tone>

type ToneKey = keyof typeof TONES
export type SoundKey = "none" | "custom" | ToneKey
export const TONE_KEYS = Object.keys(TONES) as ReadonlyArray<ToneKey>
export const SOUND_KEYS: ReadonlyArray<SoundKey> = ["none", ...TONE_KEYS, "custom"]
export const toneName = (key: ToneKey): Words => TONES[key].name

type Side = Trade["side"]
const storageKey = (side: Side): string => `tideonix.alertSound.${side}`
/** Penyimpanan browser hanya sekitar 5 MB dan dipakai bersama pengaturan lain. */
export const MAX_SOUND_BYTES = 1_000_000

export interface CustomSound {
  readonly name: string
  readonly url: string
}

export const loadCustomSound = (side: Side): CustomSound | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(side)) ?? "null")
    return typeof saved?.name === "string" && typeof saved.url === "string" && saved.url.startsWith("data:") ? saved : null
  } catch {
    return null
  }
}

/** Gagal bila filenya bukan suara yang bisa diputar atau penyimpanan browser penuh. */
export const saveCustomSound = async (side: Side, file: File): Promise<CustomSound> => {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
  await new Promise<void>((resolve, reject) => {
    const audio = new Audio(url)
    audio.oncanplaythrough = () => resolve()
    audio.onerror = () => reject(new Error("unplayable"))
  })
  const sound = { name: file.name, url }
  localStorage.setItem(storageKey(side), JSON.stringify(sound))
  return sound
}

let context: AudioContext | undefined
let playing: HTMLAudioElement | undefined

const playTone = async ({ notes, wave }: Tone, volume: number): Promise<void> => {
  context ??= new AudioContext()
  await context.resume()
  const now = context.currentTime
  for (const [frequency, startsAt, seconds] of notes) {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = wave
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(volume * .4, now + startsAt)
    gain.gain.exponentialRampToValueAtTime(.0001, now + startsAt + seconds)
    oscillator.connect(gain).connect(context.destination)
    oscillator.start(now + startsAt)
    oscillator.stop(now + startsAt + seconds)
  }
}

/** `volume` antara 0 dan 1. Browser menahan suara sampai halamannya pernah diklik. */
export const playSound = async (side: Side, key: SoundKey, volume: number): Promise<void> => {
  playing?.pause()
  if (key === "none" || volume === 0) return
  if (key !== "custom") return playTone(TONES[key], volume)
  const sound = loadCustomSound(side)
  if (sound === null) return
  playing = new Audio(sound.url)
  playing.volume = volume
  await playing.play()
}
