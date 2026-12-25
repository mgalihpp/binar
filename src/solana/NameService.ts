import { type Address, getAddressEncoder, getProgramDerivedAddress } from "@solana/addresses"
import type { OnChainIdentity } from "../domain/Wallet.ts"
import { reader } from "./bytes.ts"
import {
  FAVOURITE_DOMAIN_PROGRAM,
  NAME_SERVICE_PROGRAM,
  REVERSE_LOOKUP_CLASS,
  TWITTER_ROOT,
  TWITTER_VERIFICATION_AUTHORITY
} from "./programs.ts"

const HEADER_LENGTH = 96
const HEADER_OWNER_OFFSET = 32
const encoder = getAddressEncoder()
const EMPTY_SEED = new Uint8Array(32)

export const NO_IDENTITY: OnChainIdentity = { domain: null, twitter: null }

interface NameKey {
  readonly name: string
  readonly nameClass?: Address
  readonly parent?: Address
}

const nameAccount = async ({ name, nameClass, parent }: NameKey): Promise<Address> => {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`SPL Name Service${name}`)))
  const [address] = await getProgramDerivedAddress({
    programAddress: NAME_SERVICE_PROGRAM,
    seeds: [
      hash,
      nameClass === undefined ? EMPTY_SEED : encoder.encode(nameClass),
      parent === undefined ? EMPTY_SEED : encoder.encode(parent)
    ]
  })
  return address
}

export const favouriteDomainAccount = async (wallet: Address): Promise<Address> => {
  const [address] = await getProgramDerivedAddress({
    programAddress: FAVOURITE_DOMAIN_PROGRAM,
    seeds: ["favourite_domain", encoder.encode(wallet)]
  })
  return address
}

export const twitterAccount = (wallet: Address): Promise<Address> =>
  nameAccount({ name: wallet, nameClass: TWITTER_VERIFICATION_AUTHORITY, parent: TWITTER_ROOT })

export const reverseLookupAccount = (domain: Address): Promise<Address> =>
  nameAccount({ name: domain, nameClass: REVERSE_LOOKUP_CLASS })

export const decodeFavouriteDomain = (data: Uint8Array): Address | null =>
  data.length >= 33 ? reader(data).address(1) : null

export const decodeNameOwner = (data: Uint8Array): Address | null =>
  data.length >= HEADER_LENGTH ? reader(data).address(HEADER_OWNER_OFFSET) : null

const decodeString = (data: Uint8Array, offset: number): string | null => {
  if (data.length < offset + 4) return null
  const length = new DataView(data.buffer, data.byteOffset).getUint32(offset, true)
  const bytes = data.subarray(offset + 4, offset + 4 + length)
  return bytes.length === length && length > 0 ? new TextDecoder().decode(bytes).replaceAll("\0", "") : null
}

export const decodeDomainName = (data: Uint8Array): string | null => decodeString(data, HEADER_LENGTH)

/** Setelah header ada kunci registry 32 byte, baru handle-nya. */
export const decodeTwitterHandle = (data: Uint8Array): string | null => decodeString(data, HEADER_LENGTH + 32)
