import { type Address, isAddress } from "@solana/addresses"
import { Effect, Schema } from "effect"
import { UserInputError } from "./Errors.ts"
import { words } from "./Words.ts"

export const SolanaAddress = Schema.String.pipe(
  Schema.refine((value): value is Address => isAddress(value))
)

const ADDRESS_IN_TEXT = /[1-9A-HJ-NP-Za-km-z]{32,44}/

/** Menerima alamat polos maupun tautan Meteora, Jupiter, GMGN, dan sejenisnya. */
export const parseAddress = (text: string): Effect.Effect<Address, UserInputError> => {
  const candidate = ADDRESS_IN_TEXT.exec(text)?.[0]
  return candidate !== undefined && isAddress(candidate)
    ? Effect.succeed(candidate)
    : Effect.fail(new UserInputError({ 
      words: words("Alamat tidak valid. Tempel alamat token atau pool yang lengkap.", "That address is not valid. Paste the full token or pool address.")
    }))
}
