import { Schema } from "effect"

const Words = Schema.Struct({ id: Schema.String, en: Schema.String })

/** `words` aman ditampilkan: tidak pernah memuat URL, karena URL RPC dan Telegram berisi kunci. */
export class SourceError extends Schema.TaggedError<SourceError>()("SourceError", {
  source: Schema.Literals(["meteora", "solana", "telegram", "jupiter", "geckoterminal", "label-file", "alert-file"]),
  reason: Schema.Literals(["rate-limited", "unavailable", "unsupported", "invalid-data", "rejected"]),
  words: Words
}) {}

export class UserInputError extends Schema.TaggedError<UserInputError>()("UserInputError", {
  words: Words
}) {}
