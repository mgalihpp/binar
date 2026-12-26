import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { Effect } from "effect"
import { SourceError, UserInputError } from "../domain/Errors.ts"
import { type AlertRule, MAX_RULES, parseRules, withoutRule, withRule } from "../domain/TradeAlert.ts"
import { words } from "../domain/Words.ts"

type Rules = ReadonlyArray<AlertRule>

/**
 * Web dan bot Telegram bisa berjalan sebagai proses terpisah, jadi file inilah yang
 * menghubungkan keduanya. Setiap perubahan membaca dan menulis dalam satu langkah
 * sinkron, sehingga dua permintaan bersamaan tidak saling menimpa.
 */
export const makeRuleFile = (path: string) => {
  const failure = () =>
    new SourceError({
      source: "alert-file",
      reason: "invalid-data",
      words: words("File alert (.data/trade-alerts.json) tidak bisa dibaca atau ditulis.", "Couldn't read or write the alert file (.data/trade-alerts.json).")
    })
  const load = (): Rules => (existsSync(path) ? parseRules(JSON.parse(readFileSync(path, "utf8"))) : [])
  const store = (rules: Rules): Rules => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(`${path}.tmp`, JSON.stringify(rules, null, 2))
    renameSync(`${path}.tmp`, path)
    return rules
  }
  return {
    read: Effect.try({ try: load, catch: failure }),
    save: (rule: AlertRule): Effect.Effect<Rules, SourceError | UserInputError> =>
      Effect.try({
        try: () => {
          const next = withRule(load(), rule)
          return next.length > MAX_RULES ? null : store(next)
        },
        catch: failure
      }).pipe(Effect.flatMap((saved) =>
        saved === null
          ? Effect.fail(new UserInputError({ words: words(`Maksimal ${MAX_RULES} alert. Hapus salah satu dulu.`, `You can have up to ${MAX_RULES} alerts. Delete one first.`) }))
          : Effect.succeed(saved)
      )),
    remove: (mint: string) => Effect.try({ try: () => store(withoutRule(load(), mint)), catch: failure })
  }
}
export type RuleFile = ReturnType<typeof makeRuleFile>

export const ruleFile = makeRuleFile(fileURLToPath(new URL("../../.data/trade-alerts.json", import.meta.url)))
