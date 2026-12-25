import { Schema } from "effect"
import { DiscoveryPage } from "../../src/meteora/Wire.ts"
import { toPool } from "../../src/meteora/toPool.ts"
import mainnet from "../fixtures/mainnet.json"

/** Data asli mainnet yang direkam pada satu waktu. Dipakai oleh tes saja, tidak pernah oleh aplikasi. */
const { data } = Schema.decodeUnknownSync(DiscoveryPage)({ total: mainnet.wires.length, data: mainnet.wires })
const [solUsdc, scaled, solFirst] = data.map((wire) => toPool(wire, undefined, mainnet.capturedAt))
if (solUsdc === undefined || scaled === undefined || solFirst === undefined) throw new Error("fixture tidak lengkap")

export const pools = { solUsdc, scaled, solFirst }
export const capturedAt = mainnet.capturedAt
export const slot = mainnet.slot
export const pairData = (i: number): Uint8Array => Buffer.from(mainnet.pairs[i] ?? "", "base64")
export const binArray = { ...mainnet.binArray, data: Buffer.from(mainnet.binArray.data, "base64") }
export const mintData: ReadonlyArray<unknown> = mainnet.mints
