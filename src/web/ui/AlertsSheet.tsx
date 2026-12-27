import { type ChangeEvent, type CSSProperties, useRef, useState } from "react"
import { type Trade, WATCHED_GROUPS } from "../../domain/Trade.ts"
import { type AlertRule, defaultRule, MAX_RULES, SIDES, type TradeAlert } from "../../domain/TradeAlert.ts"
import type { Words } from "../../domain/Words.ts"
import { usd } from "../../report/format.ts"
import { say, tell } from "../../report/language.ts"
import { groupLabel, sideLabel, traderName } from "../../report/trades.ts"
import { loadCustomSound, MAX_SOUND_BYTES, playSound, saveCustomSound, type SoundKey, TONE_KEYS, toneName } from "./alertSound.ts"
import { clearHistory, deleteRule, DURATIONS, type Position, POSITIONS, saveRule, setLook, useActiveAlertCount, useAlertRule, useAlerts } from "./alertStore.ts"
import { visitAlert, visitToken } from "./data.ts"
import { Elapsed, Icon, Switch, TokenIcon } from "./parts.tsx"
import { Choice, Menu, Select } from "./Menu.tsx"
import { Sheet } from "./Sheet.tsx"
import { TelegramForm, TelegramRow } from "./TelegramForm.tsx"
import { showAlerts } from "./TradeAlerts.tsx"
import { sideTone } from "./trader.tsx"

type Token = Pick<AlertRule, "mint" | "symbol" | "icon">
type View = { readonly page: "list" } | { readonly page: "look" } | { readonly page: "telegram" } | { readonly page: "rule"; readonly rule: AlertRule }

const toggled = <A,>(items: ReadonlyArray<A>, item: A, isIn: boolean): ReadonlyArray<A> =>
  isIn ? [...items, item] : items.filter((other) => other !== item)

const MINIMUM_PRESETS = [100_000, 200_000, 300_000, 400_000, 500_000] as const

const describeRule = ({ kinds, minUsd, sides }: AlertRule): string => {
  const side = sides.length === SIDES.length ? say("Beli dan jual", "Buys and sells") : sides.map(sideLabel).join()
  const kind = kinds.length === WATCHED_GROUPS.length ? say("semua golongan", "all groups") : kinds.map(groupLabel).join(", ")
  return `${side}, ${kind}, ≥ ${usd(minUsd)}`
}

interface RuleFormProps {
  readonly initial: AlertRule
  readonly onDone: () => void
  /** Tidak ada bila aturannya dibuka dari laporan token itu sendiri. */
  readonly onVisit?: () => void
}

const RuleForm = ({ initial, onDone, onVisit }: RuleFormProps) => {
  const isSaved = useAlerts().rules.some(({ mint }) => mint === initial.mint)
  const [rule, setRule] = useState(initial)
  const [minimum, setMinimum] = useState(String(initial.minUsd))
  const [isCustom, setIsCustom] = useState(!MINIMUM_PRESETS.some((value) => value === initial.minUsd))
  const [error, setError] = useState<Words | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const minUsd = Number(minimum)
  const isValid = rule.sides.length > 0 && rule.kinds.length > 0 && minUsd >= 1
  const run = async (action: Promise<Words | null>) => {
    setIsBusy(true)
    const failure = await action
    setIsBusy(false)
    if (failure === null) onDone()
    else setError(failure)
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (isValid) void run(saveRule({ ...rule, minUsd }))
      }}
    >
      <div className="sheet-body">
        {onVisit === undefined ? null : <button type="button" className="look-link token-link" onClick={onVisit}><TokenIcon token={rule} /><span className="stack"><b>{rule.symbol}</b><small>{say("Buka halaman pool", "Open pool page")}</small></span><Icon name="down" /></button>}
        <Switch isOn={rule.isOn} onChange={(isOn) => setRule({ ...rule, isOn })}><b>{say("Alert aktif", "Alert on")}</b></Switch>
        <h3>{say("Kabari saat ada yang", "Notify me when someone")}</h3>
        {SIDES.map((side) => <Switch key={side} isOn={rule.sides.includes(side)} onChange={(isIn) => setRule({ ...rule, sides: toggled(rule.sides, side, isIn) })}>{side === "buy" ? say("Beli", "Buys") : say("Jual", "Sells")}</Switch>)}
        <h3>{say("Dari golongan", "From these groups")}</h3>
        {WATCHED_GROUPS.map((kind) => <Switch key={kind} isOn={rule.kinds.includes(kind)} onChange={(isIn) => setRule({ ...rule, kinds: toggled(rule.kinds, kind, isIn) })}>{groupLabel(kind)}</Switch>)}
        <div className="field">
          <span>{say("Nilai minimal (USD)", "Minimum value (USD)")}</span>
          <div className={`minimum-options${isCustom ? " is-custom" : ""}`}>
            {isCustom ? <input aria-label={say("Nilai kustom (USD)", "Custom value (USD)")} type="number" inputMode="decimal" min="1" step="any" value={minimum} onChange={(event) => setMinimum(event.target.value)} /> : null}
            <Menu
              className="minimum-menu"
              label={say("Pilih nilai minimal", "Choose minimum value")}
              selected={isCustom ? "custom" : minimum}
              onChoose={(value) => {
                setIsCustom(value === "custom")
                if (value !== "custom") setMinimum(value)
              }}
              options={[
                ...MINIMUM_PRESETS.map((value) => ({
                  key: String(value),
                  content: <Choice isActive={!isCustom && minimum === String(value)}><span>{usd(value)}</span></Choice>
                })),
                { key: "custom", content: <Choice isActive={isCustom}><span>{say("Kustom", "Custom")}</span></Choice> }
              ]}
            >
              {isCustom ? null : <span>{usd(minUsd)}</span>}
            </Menu>
          </div>
        </div>
        {isValid ? null : <p className="warn">{say("Pilih minimal satu arah dan satu golongan, dengan nilai mulai $1.", "Pick at least one side and one group, with a value of $1 or more.")}</p>}
        {error === null ? null : <p className="bad" role="alert">{tell(error)}</p>}
      </div>
      <footer>
        {isSaved ? <button type="button" className="button bad" disabled={isBusy} onClick={() => run(deleteRule(rule.mint))}>{say("Hapus", "Delete")}</button> : null}
        <button type="submit" className="button primary" disabled={!isValid || isBusy}>{say("Simpan", "Save")}</button>
      </footer>
    </form>
  )
}

const POSITION_LABELS: Record<Position, () => string> = {
  "top-left": () => say("Kiri atas", "Top left"),
  "top-center": () => say("Tengah atas", "Top center"),
  "top-right": () => say("Kanan atas", "Top right"),
  "bottom-left": () => say("Kiri bawah", "Bottom left"),
  "bottom-center": () => say("Tengah bawah", "Bottom center"),
  "bottom-right": () => say("Kanan bawah", "Bottom right")
}

/** Suara bawaan atau file milik pengguna, dipilih terpisah untuk beli dan jual. */
const SoundPicker = ({ label, onChoose, onError, selected, side, volume }: { label: string; side: Trade["side"]; selected: SoundKey; volume: number; onChoose: (key: SoundKey) => void; onError: (error: string | null) => void }) => {
  const [custom, setCustom] = useState(() => loadCustomSound(side))
  const fileInput = useRef<HTMLInputElement>(null)
  const play = (key: SoundKey) => void playSound(side, key, volume).catch(() => {})
  const upload = async ({ currentTarget }: ChangeEvent<HTMLInputElement>) => {
    const file = currentTarget.files?.[0]
    currentTarget.value = ""
    if (file === undefined) return
    if (file.size > MAX_SOUND_BYTES) return onError(say("File terlalu besar. Maksimal 1 MB.", "That file is too large. The limit is 1 MB."))
    try {
      setCustom(await saveCustomSound(side, file))
      onError(null)
      onChoose("custom")
      play("custom")
    } catch {
      onError(say("File itu tidak bisa dipakai. Coba MP3 atau WAV lain yang lebih kecil.", "That file can't be used. Try a smaller MP3 or WAV."))
    }
  }
  return (
    <div className="field">
      <span>{label}</span>
      <div className="sound-picker">
        <Select<SoundKey>
          label={label}
          selected={selected}
          options={[
            { key: "none", name: say("Tanpa suara", "No sound") },
            ...TONE_KEYS.map((key) => ({ key, name: tell(toneName(key)) })),
            ...(custom === null ? [] : [{ key: "custom" as const, name: custom.name }])
          ]}
          onChoose={(key) => {
            onChoose(key)
            play(key)
          }}
        />
        <button type="button" className="round" aria-label={`${say("Putar", "Play")} ${label}`} onClick={() => play(selected)}><Icon name="play" /></button>
        <button type="button" className="round" title={say("Upload suara sendiri", "Upload your own sound")} aria-label={`${say("Upload suara sendiri", "Upload your own sound")}: ${label}`} onClick={() => fileInput.current?.click()}><Icon name="upload" /></button>
      </div>
      <input ref={fileInput} type="file" accept="audio/*" hidden onChange={upload} />
    </div>
  )
}

const sampleAlert = () => ({
  mint: "So11111111111111111111111111111111111111112",
  symbol: "SOL",
  icon: "https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png",
  trade: {
    id: `contoh-${Date.now()}`,
    side: Math.random() < .5 ? "buy" as const : "sell" as const,
    trader: { address: "", name: say("Contoh alert", "Sample alert"), twitter: null, kinds: ["whale" as const] },
    valueUsd: 12_300,
    amount: 200,
    tradedAt: Date.now(),
    signature: "",
    ownership: "confirmed" as const
  }
})

const LookForm = () => {
  const { look } = useAlerts()
  const [error, setError] = useState<string | null>(null)
  const setNotifying = async (isOn: boolean) => {
    if (!isOn) return setLook({ isNotifying: false })
    const permission = "Notification" in window ? await Notification.requestPermission() : "denied"
    setLook({ isNotifying: permission === "granted" })
    setError(permission === "granted" ? null : say("Notifikasi diblokir browser. Izinkan dulu lewat pengaturan situs.", "Your browser is blocking notifications. Allow them in the site settings first."))
  }

  return (
    <>
      <div className="sheet-body">
        <h3>{say("Posisi", "Position")}</h3>
        <div className="screen-picker" role="group" aria-label={say("Posisi alert di layar", "Alert position on screen")}>
          {POSITIONS.map((position) => <button key={position} type="button" title={POSITION_LABELS[position]()} aria-label={POSITION_LABELS[position]()} aria-pressed={look.position === position} onClick={() => setLook({ position })}><i /></button>)}
        </div>
        <p className="muted">{POSITION_LABELS[look.position]()}. {say("Di HP alert selebar layar, jadi hanya atas atau bawah yang berpengaruh.", "On phones alerts span the screen, so only top or bottom matters.")}</p>
        <div className="field">
          <span>{say("Lama tampil", "Show for")}</span>
          <Select
            label={say("Lama tampil", "Show for")}
            selected={String(look.seconds)}
            options={DURATIONS.map((seconds) => ({ key: String(seconds), name: seconds === 0 ? say("Sampai ditutup", "Until dismissed") : say(`${seconds} detik`, `${seconds} seconds`) }))}
            onChoose={(seconds) => setLook({ seconds: Number(seconds) })}
          />
        </div>
        <h3>{say("Suara", "Sound")}</h3>
        <SoundPicker side="buy" label={say("Saat beli", "On buys")} selected={look.buySound} volume={look.volume} onError={setError} onChoose={(buySound) => setLook({ buySound })} />
        <SoundPicker side="sell" label={say("Saat jual", "On sells")} selected={look.sellSound} volume={look.volume} onError={setError} onChoose={(sellSound) => setLook({ sellSound })} />
        <label className="field">
          <span>Volume <span className="muted">{Math.round(look.volume * 100)}%</span></span>
          <input type="range" min="0" max="1" step="0.05" style={{ "--fill": `${look.volume * 100}%` } as CSSProperties} value={look.volume} onChange={(event) => setLook({ volume: Number(event.target.value) })} />
        </label>
        <p className="muted">{say("Tekan tombol panah untuk upload suara sendiri: MP3 atau WAV, maksimal 1 MB.", "Press the arrow button to upload your own sound: MP3 or WAV, up to 1 MB.")}</p>
        <Switch isOn={look.isNotifying} onChange={(isOn) => void setNotifying(isOn)}>{say("Notifikasi saat tab lain dibuka", "Notify me while in another tab")}</Switch>
        {error === null ? null : <p className="bad" role="alert">{error}</p>}
      </div>
      <footer>
        <button type="button" className="button primary" onClick={() => showAlerts([sampleAlert()])}>{say("Coba alert", "Test alert")}</button>
      </footer>
    </>
  )
}

const RuleList = ({ onEdit, onLook, onTelegram, onVisit }: { onEdit: (rule: AlertRule) => void; onLook: () => void; onTelegram: () => void; onVisit: (alert: TradeAlert) => void }) => {
  const { history, isShared, rules } = useAlerts()
  const [error, setError] = useState<Words | null>(null)
  return (
    <div className="sheet-body">
      <button type="button" className="look-link" onClick={onLook}><Icon name="bell" /><span>{say("Suara, posisi, dan durasi", "Sound, position, and duration")}</span><Icon name="down" /></button>
      <TelegramRow onOpen={onTelegram} />
      <h3>{say("Token yang dipantau", "Watched tokens")} <span className="muted">{rules.length}/{MAX_RULES}</span></h3>
      {rules.length === 0
        ? <p className="muted">{say("Belum ada. Buka sebuah token, pilih Trade, lalu tekan Pasang alert.", "None yet. Open a token, go to Trades, then press Set alert.")}</p>
        : (
          <ul className="rules">
            {rules.map((rule) => (
              <li key={rule.mint}>
                <button type="button" className="rule" onClick={() => onEdit(rule)}>
                  <TokenIcon token={rule} />
                  <span className="stack"><b>{rule.symbol}</b><small>{describeRule(rule)}</small></span>
                </button>
                <label className="switch"><input type="checkbox" role="switch" aria-label={`Alert ${rule.symbol}`} checked={rule.isOn} onChange={async ({ target }) => setError(await saveRule({ ...rule, isOn: target.checked }))} /></label>
              </li>
            ))}
          </ul>
        )}
      {error === null ? null : <p className="bad" role="alert">{tell(error)}</p>}
      <p className="muted">
        {isShared
          ? say("Muncul di sini selama web terbuka, dan di Telegram selama bot server berjalan.", "Shown here while the web app is open, and on Telegram while the server's bot is running.")
          : say("Alert hanya dicek selama web ini terbuka di sebuah tab, termasuk yang dikirim ke Telegram.", "Alerts are only checked while this web app is open in a tab, including the ones sent to Telegram.")}
      </p>
      <h3 className="with-action">{say("Riwayat", "History")}{history.length === 0 ? null : <button type="button" onClick={clearHistory}>{say("Hapus", "Clear")}</button>}</h3>
      {history.length === 0
        ? <p className="muted">{say("Alert yang muncul akan tercatat di sini.", "Alerts you receive are listed here.")}</p>
        : (
          <ul className="history">
            {history.map((alert) => {
              const { symbol, trade } = alert
              return (
                <li key={trade.id}>
                  <button type="button" onClick={() => onVisit(alert)}>
                    <TokenIcon token={alert} />
                    <span className="stack"><b><span className={sideTone(trade.side)}>{sideLabel(trade.side)} {usd(trade.valueUsd)}</span> {symbol}</b><small>{traderName(trade.trader)}</small></span>
                    <small><Elapsed since={trade.tradedAt} /></small>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
    </div>
  )
}

const titleOf = (view: View): string =>
  view.page === "rule" ? `Alert ${view.rule.symbol}` : view.page === "look" ? say("Suara dan tampilan", "Sound and display") : view.page === "telegram" ? "Telegram" : say("Alert", "Alerts")

const AlertsSheet = ({ initial, onClose }: { initial: View; onClose: () => void }) => {
  const [view, setView] = useState(initial)
  const back = () => setView({ page: "list" })
  return (
    <Sheet title={titleOf(view)} className="alerts-sheet" onClose={onClose} {...(view.page === "list" ? {} : { onBack: back })}>
      {(close) => view.page === "rule"
        ? <RuleForm
            initial={view.rule}
            onDone={initial.page === "rule" ? close : back}
            {...(initial.page === "rule" ? {} : { onVisit: () => { close(); visitToken(view.rule.mint) } })}
          />
        : view.page === "look"
        ? <LookForm />
        : view.page === "telegram"
        ? <TelegramForm />
        : <RuleList onEdit={(rule) => setView({ page: "rule", rule })} onLook={() => setView({ page: "look" })} onTelegram={() => setView({ page: "telegram" })} onVisit={(alert) => { close(); visitAlert(alert) }} />}
    </Sheet>
  )
}

export const AlertsButton = () => {
  const [isOpen, setIsOpen] = useState(false)
  const active = useActiveAlertCount()
  return (
    <>
      <button type="button" className="round alerts-button" aria-label={say("Atur alert", "Manage alerts")} title={say("Atur alert", "Manage alerts")} onClick={() => setIsOpen(true)}>
        <Icon name="bell" />{active === 0 ? null : <span className="count">{active}</span>}
      </button>
      {isOpen ? <AlertsSheet initial={{ page: "list" }} onClose={() => setIsOpen(false)} /> : null}
    </>
  )
}

/** Membuka aturan token yang sedang dilihat. */
export const TokenAlertButton = ({ compact = false, token }: { compact?: boolean; token: Token }) => {
  const [isOpen, setIsOpen] = useState(false)
  const rule = useAlertRule(token.mint)
  return (
    <>
      <button type="button" className={compact ? "header-action" : "chip-button"} data-active={rule?.isOn ? "" : undefined} aria-label={say("Atur alert token", "Set token alert")} title={say("Atur alert token", "Set token alert")} onClick={() => setIsOpen(true)}>
        <Icon name="bell" />{compact ? null : rule === undefined ? say("Pasang alert", "Set alert") : rule.isOn ? `Alert ≥ ${usd(rule.minUsd)}` : say("Alert mati", "Alert off")}
      </button>
      {isOpen ? <AlertsSheet initial={{ page: "rule", rule: rule ?? defaultRule(token) }} onClose={() => setIsOpen(false)} /> : null}
    </>
  )
}
