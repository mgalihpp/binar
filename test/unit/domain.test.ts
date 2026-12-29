import { address } from "@solana/addresses"
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { parseAddress } from "../../src/domain/Address.ts"
import { assessPool, decideVerdict } from "../../src/domain/Assessment.ts"
import { ramp, weightedScore } from "../../src/domain/Criteria.ts"
import { estimateLp, simulateSpread } from "../../src/domain/LpEstimate.ts"
import type { MintFacts } from "../../src/domain/Mint.ts"
import type { Pool } from "../../src/domain/Pool.ts"
import { detectSignals, groupHits, needsAlert, type RadarHit, tokenGroup } from "../../src/domain/Radar.ts"
import { mintRisks } from "../../src/domain/Risk.ts"
import { isSmartLp, isWhale, labelledName } from "../../src/domain/Wallet.ts"
import { cleanAvatar, cleanEmoji, labelFromJupiter } from "../../src/wallets/Labels.ts"
import { capturedAt as now, pools } from "./fixtures.ts"
import { words } from "../../src/domain/Words.ts"
import { explainVerdict } from "../../src/report/summary.ts"

const HOUR = 3_600_000
const pool = pools.solUsdc
const verified = { kind: "verified", slot: 1, priceGapPct: 0 } as const
const assess = (subject: Pool) => assessPool({ pool: subject, mints: [], verification: verified, now })

test("simulasi LP: harga tetap tidak untung maupun rugi", () => {
  const { hold, value } = simulateSpread({ start: 1, end: 1, low: 0.5, high: 2 })
  expect(value).toBeCloseTo(1, 6)
  expect(hold).toBeCloseTo(1, 6)
})

test("simulasi LP: nilai posisi tidak pernah melebihi hold", () => {
  for (const end of [0.5, 0.7, 1.3, 2]) {
    const { hold, value } = simulateSpread({ start: 1, end, low: 0.5, high: 2 })
    expect(value).toBeLessThanOrEqual(hold + 1e-9)
  }
  expect(simulateSpread({ start: 1, end: 0.5, low: 0.5, high: 2 }).value).toBeLessThan(1)
})

test("pool yang TVL-nya baru terkuras tidak terlihat menguntungkan", () => {
  const drained = { ...pool, tvl: pool.tvl / 10, day: { ...pool.day, tvlChangePct: -90 } }
  const steady = { ...pool, day: { ...pool.day, tvlChangePct: 0 } }
  expect(estimateLp(drained)?.feePct).toBeCloseTo(estimateLp(steady)?.feePct ?? Number.NaN, 6)
})

test("pool muda dihitung sejak harga pertamanya", () => {
  const young = { ...pool, day: { ...pool.day, priceTrend: [0, 0, 0, ...pool.day.priceTrend.slice(3)] } }
  expect(estimateLp(young)).not.toBeNull()
})

test("kurva skor menginterpolasi dan berhenti di ujung", () => {
  const curve = [[0, 0], [10, 1]] as const
  expect([-5, 0, 5, 10, 99].map((value) => ramp(curve, value))).toEqual([0, 0, 0.5, 1, 1])
  expect(weightedScore([])).toBe(0)
})

test("verdict: risiko serius selalu menang, dan layak wajib terverifikasi serta untung", () => {
  const estimate = { feePct: 2, valueChangePct: 0, divergencePct: 0, netPct: 2, rangeLow: 1, rangeHigh: 2 }
  const good = { score: 90, risks: [], estimate, isVerifiedOnChain: true }
  expect(decideVerdict(good)).toBe("layak")
  expect(decideVerdict({ ...good, isVerifiedOnChain: false })).toBe("pantau")
  expect(decideVerdict({ ...good, estimate: { ...estimate, netPct: -1 } })).toBe("pantau")
  expect(decideVerdict({ ...good, score: 40 })).toBe("lewati")
  expect(decideVerdict({ ...good, risks: [{ severity: "hold", message: words("", "") }] })).toBe("pantau")
  expect(decideVerdict({ ...good, risks: [{ severity: "warn", message: words("", "") }] })).toBe("layak")
  expect(decideVerdict({ ...good, risks: [{ severity: "block", message: words("", "") }] })).toBe("hindari")
})

const safeMint: MintFacts = {
  address: pool.base.address,
  program: "spl-token-2022",
  decimals: 9,
  uiMultiplier: 1,
  supply: 1,
  mintAuthority: null,
  freezeAuthority: null,
  permanentDelegate: null,
  transferFeeBps: 0,
  transferFeeAuthority: null,
  transferHookProgram: null,
  defaultFrozen: false,
  paused: false,
  pauseAuthority: null,
  nonTransferable: false,
  slot: 1
}

test("kewenangan berbahaya memblokir token tak dikenal dan hanya memperingatkan token resmi", () => {
  const stranger = { symbol: "X", isVerified: false }
  expect(mintRisks(safeMint, stranger)).toEqual([])
  for (const change of [{ freezeAuthority: "a" }, { mintAuthority: "a" }, { permanentDelegate: "a" }, { transferFeeBps: 500 }]) {
    const mint = { ...safeMint, ...change }
    expect(mintRisks(mint, stranger).map(({ severity }) => severity)).toEqual(["block"])
    expect(mintRisks(mint, { ...stranger, isVerified: true }).map(({ severity }) => severity)).toEqual(["warn"])
  }
  expect(mintRisks({ ...safeMint, paused: true }, { ...stranger, isVerified: true })[0]?.severity).toBe("block")
})

test("token berumur beberapa jam atau yang sedang anjlok tidak pernah layak, setinggi apa pun skornya", () => {
  const newborn = { ...pool, base: { ...pool.base, createdAt: now - 4 * HOUR } }
  const falling = { ...pool, day: { ...pool.day, maxPrice: pool.price / 0.4 } }
  for (const subject of [newborn, falling]) {
    expect(assess(subject).risks.some(({ severity }) => severity === "hold")).toBe(true)
    expect(assess(subject).verdict).not.toBe("layak")
  }
})

test("whale dan smart LP", () => {
  expect(isWhale({ supplyPct: 1, valueUsd: 10 })).toBe(true)
  expect(isWhale({ supplyPct: 0.1, valueUsd: 100_000 })).toBe(true)
  expect(isWhale({ supplyPct: 0.9, valueUsd: 99_000 })).toBe(false)
  expect(isSmartLp({ closedPositions: 30, pnlSol: 5, pnlSolPct: 1, pnlUsd: 0 })).toBe(true)
  expect(isSmartLp({ closedPositions: 29, pnlSol: 500, pnlSolPct: 1, pnlUsd: 0 })).toBe(false)
})

test("KOL wajib punya akun X, dan bursa atau pool tidak pernah jadi KOL", () => {
  const base = { address: pool.base.address, walletCategories: ["influencer"] }
  const twitter = { twitter: { username: "seseorang" } }
  expect(labelFromJupiter({ ...base, usernames: twitter })?.kind).toBe("kol")
  expect(labelFromJupiter(base)).toBeNull()
  expect(labelFromJupiter({ ...base, usernames: twitter, tags: [{ id: "CEX", name: "MEXC" }] })?.kind).toBe("exchange")
  expect(labelFromJupiter({ ...base, usernames: twitter, tags: [{ id: "Pool", name: "Raydium" }] })).toBeNull()
  expect(labelFromJupiter({ ...base, usernames: twitter })?.emoji).toBeNull()
  expect(labelFromJupiter({ ...base, usernames: twitter })?.avatar).toBeNull()
  expect(labelFromJupiter({
    ...base,
    usernames: { twitter: { username: "seseorang", avatarUrl: "https://pbs.twimg.com/profile_images/1_normal.jpg" } }
  })?.avatar).toBe("https://pbs.twimg.com/profile_images/1_normal.jpg")
})

test("tanpa foto profil, emoji tampil di depan nama", () => {
  expect(labelledName({ name: "Cupsey", emoji: "🥤", avatar: null })).toBe("🥤 Cupsey")
  expect(labelledName({ name: "Cupsey", emoji: "🥤", avatar: "https://pbs.twimg.com/profile_images/1_normal.jpg" })).toBe("Cupsey")
  expect(labelledName({ name: "Cupsey", emoji: null, avatar: null })).toBe("Cupsey")
  expect(cleanEmoji(" 🐺 ")).toBe("🐺")
  expect(cleanEmoji("")).toBeNull()
  expect(cleanEmoji("\u0000")).toBeNull()
  expect(cleanAvatar("https://pbs.twimg.com/profile_images/1_normal.jpg")).toBe("https://pbs.twimg.com/profile_images/1_normal.jpg")
  expect(cleanAvatar("https://static.datapi.jup.ag/images/kol-avatars/abc.jpg")).toBe("https://static.datapi.jup.ag/images/kol-avatars/abc.jpg")
  expect(cleanAvatar("https://evil.example/avatar.jpg")).toBeNull()
  expect(cleanAvatar("javascript:alert(1)")).toBeNull()
})

const calm: Pool = { ...pool, createdAt: now - 100 * HOUR, day: { ...pool.day, volume: 48_000, positionsCreated: 48 } }
const pulse = { ...pool.day, timeframe: "30m", volume: 1_000, positionsCreated: 1, uniqueTraders: 50 } as const
const signalsOf = (subject: Pool, change: Partial<typeof pool.day>) =>
  detectSignals({ assessment: assess(subject), pulse: { ...pulse, ...change }, now }).map(({ kind }) => kind)

test("radar diam saat biasa dan berbunyi saat melonjak", () => {
  expect(signalsOf(calm, {})).toEqual([])
  expect(signalsOf(calm, { volume: 6_000 })).toEqual(["volume-spike"])
  expect(signalsOf(calm, { volume: 6_000, uniqueTraders: 3 })).toEqual([])
  expect(signalsOf(calm, { positionsCreated: 6 })).toEqual(["lp-rush"])
  expect(signalsOf(calm, { volume: 6_000, positionsCreated: 6 })).toEqual(["volume-spike", "lp-rush"])
  expect(signalsOf({ ...calm, createdAt: now - HOUR }, { volume: 6_000, positionsCreated: 12 })).toEqual(["new-pool"])
})

test("koin baru yang ramai masuk radar tanpa harus tiga kali lipat", () => {
  const fresh: Pool = {
    ...calm,
    createdAt: now - 5 * HOUR,
    base: { ...pool.base, tags: ["meme"], createdAt: now - 5 * HOUR }
  }
  expect(signalsOf(fresh, { volume: 3_500, uniqueTraders: 20 })).toEqual(["new-pool"])
  expect(signalsOf(fresh, { volume: 3_500, uniqueTraders: 3 })).toEqual([])
  expect(signalsOf(fresh, { volume: 2_000, uniqueTraders: 20 })).toEqual([])
  expect(signalsOf({ ...fresh, base: { ...fresh.base, createdAt: now - 8 * 24 * HOUR } }, { volume: 3_500, uniqueTraders: 20 })).toEqual([])
  expect(signalsOf({ ...fresh, base: { ...fresh.base, tags: ["stocks"] } }, { volume: 3_500, uniqueTraders: 20 })).toEqual([])
})

test("token dikelompokkan menurut jenis dulu, baru umur", () => {
  const DAY = 24 * HOUR
  const groupOf = (tags: ReadonlyArray<string>, createdAt: number) => tokenGroup({ ...pool.base, tags, createdAt }, now)
  expect(groupOf(["verified", "major"], now - 900 * DAY)).toBe("major")
  expect(groupOf(["stocks", "rwa"], now - DAY)).toBe("stock")
  expect(groupOf(["unknown"], now - 7 * DAY)).toBe("new")
  expect(groupOf(["meme"], now - DAY)).toBe("new")
  expect(groupOf(["meme"], now - 8 * DAY)).toBe("meme")
  expect(groupOf(["unknown"], now - 8 * DAY)).toBe("other")
  expect(groupOf(["meme"], 0)).toBe("meme")
})

test("grup radar selalu lengkap dan berurutan, termasuk yang kosong, tanpa mengubah urutan pool", () => {
  const hit = (name: string, tags: ReadonlyArray<string>): RadarHit => ({
    assessment: assess({ ...pool, name, base: { ...pool.base, tags, createdAt: 0 } }),
    pulse,
    signals: []
  })
  const hits = [hit("SOL", ["major"]), hit("B", ["meme"]), hit("A", ["meme"])]
  expect(groupHits({ generatedAt: now, hits }).map(({ group, hits }) => [group, hits.map(({ assessment }) => assessment.pool.name)]))
    .toEqual([["new", []], ["meme", ["B", "A"]], ["other", []], ["major", ["SOL"]], ["stock", []]])
})

test("alert tidak diulang sebelum jeda, kecuali ada sinyal baru, dan pool berisiko tidak dikirim", () => {
  const hit: RadarHit = {
    assessment: { ...assess(calm), verdict: "pantau" },
    pulse: { ...pool.day, timeframe: "30m" },
    signals: [{ kind: "lp-rush", ratio: 4 }]
  }
  const sent = { sentAt: now, kinds: new Set(["lp-rush"] as const) }
  expect(needsAlert(hit, undefined, now)).toBe(true)
  expect(needsAlert(hit, sent, now + HOUR)).toBe(false)
  expect(needsAlert(hit, sent, now + 3 * HOUR)).toBe(true)
  expect(needsAlert({ ...hit, signals: [{ kind: "volume-spike", ratio: 5 }] }, sent, now + HOUR)).toBe(true)
  expect(needsAlert({ ...hit, assessment: { ...hit.assessment, verdict: "hindari" } }, undefined, now)).toBe(false)
})

test("alamat diterima polos maupun di dalam tautan", async () => {
  const mint = address("So11111111111111111111111111111111111111112")
  expect(await Effect.runPromise(parseAddress(` https://jup.ag/tokens/${mint}?ref=1 `))).toBe(mint)
  expect((await Effect.runPromise(Effect.flip(parseAddress("halo")))).words.id).toContain("tidak valid")
})

test("alasan verdict berupa kalimat utuh tanpa titik koma", () => {
  const risks = ["Harga turun 56% dari puncak 24 jam", "Token baru berumur 5 jam"].map((id) => ({ severity: "hold", message: words(id, id) }) as const)
  expect(explainVerdict("pantau", risks)).toBe("Harga turun 56% dari puncak 24 jam. Token baru berumur 5 jam.")
})

test("penarikan besar dihitung dari likuiditas sebelum ditarik, jadi tidak pernah lewat 100%", () => {
  const pool = pools.solUsdc
  const drained = { ...pool, tvl: 1_000, day: { ...pool.day, netDeposits: -6_930 } }
  const { risks } = assessPool({ pool: drained, mints: [], verification: { kind: "verified", slot: 1, priceGapPct: 0 }, now })
  expect(risks.map(({ message }) => message.id)).toContain("Penarikan bersih 24 jam menghabiskan 87% likuiditas")
})
