import { type FormEvent, type ReactNode, useEffect, useState } from "react"
import type { Words } from "../../domain/Words.ts"
import { say, tell } from "../../report/language.ts"
import { useAlerts } from "./alertStore.ts"
import { Elapsed, Icon, Switch } from "./parts.tsx"
import { checkBot, checkChat, connectTelegram, disconnectTelegram, findToken, sendTest, setTelegramOn, type TelegramBot, type TelegramLink, useTelegram, waitForChat } from "./telegramPush.ts"

/** Pintu masuk di daftar alert, sekaligus menunjukkan apakah pesannya sampai. */
export const TelegramRow = ({ onOpen }: { onOpen: () => void }) => {
  const link = useTelegram()
  const [tone, status] = link === null
    ? ["", say("Terima alert di HP lewat bot sendiri", "Get alerts on your phone with your own bot")]
    : !link.isOn
    ? ["", say("Dijeda", "Paused")]
    : link.last?.failure
    ? ["bad", say("Pesan terakhir gagal terkirim", "The last message wasn't delivered")]
    : ["good", say(`Aktif, dikirim ke ${link.chat.name}`, `On, sending to ${link.chat.name}`)]
  return (
    <button type="button" className="look-link telegram-row" onClick={onOpen}>
      <Icon name="send" /><span className="stack"><span>Telegram</span><small className={tone}>{status}</small></span><Icon name="down" />
    </button>
  )
}

const Preview = () => (
  <figure className="telegram-preview">
    <figcaption>{say("Contoh pesan yang kamu terima", "What you'll receive")}</figcaption>
    <div>
      <p>🟢 <b>{say("Beli", "Buy")} <span>$12.3K</span> SOL</b></p>
      <p>MC $36.7B · $61.5</p>
      <p><span>{say("Nama trader", "Trader name")}</span>, Whale, {say("14.32.05", "14:32:05")}</p>
    </div>
  </figure>
)

type StepState = "done" | "current" | "waiting"
const Step = ({ children, number, state, title }: { children: ReactNode; number: number; state: StepState; title: string }) => (
  <li data-state={state} aria-current={state === "current" ? "step" : undefined}>
    <span className="step-mark">{state === "done" ? <Icon name="check" /> : number}</span>
    <div><b>{title}</b>{children}</div>
  </li>
)

const newCode = (): string => crypto.getRandomValues(new Uint32Array(2)).reduce((code, part) => code + part.toString(36), "")

const ChatStep = ({ bot }: { bot: TelegramBot }) => {
  const [code] = useState(newCode)
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState<Words | null>(null)
  const [chatId, setChatId] = useState("")
  const [isChecking, setIsChecking] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void waitForChat(bot.token, code, controller.signal).then((found) => {
      if (found === null || controller.signal.aborted) return
      if ("id" in found && "name" in found) void connectTelegram(bot, found)
      else setFailure(found)
    })
    return () => controller.abort()
  }, [attempt, bot, code])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setIsChecking(true)
    const found = await checkChat(bot.token, chatId.trim())
    setIsChecking(false)
    if ("name" in found) void connectTelegram(bot, found)
    else setFailure(found)
  }

  return (
    <>
      <p>{say("Buka bot-mu lewat tombol ini, lalu tekan Start di Telegram. Tideonix mengenali chat-mu otomatis.", "Open your bot with this button, then press Start in Telegram. Tideonix finds your chat automatically.")}</p>
      <a className="button primary" href={`https://t.me/${bot.username}?start=${code}`} target="_blank" rel="noreferrer"><Icon name="send" />{say("Buka", "Open")} @{bot.username}</a>
      {failure === null
        ? <p className="telegram-wait" role="status"><Icon name="refresh" />{say("Menunggu kamu menekan Start…", "Waiting for you to press Start…")}</p>
        : <p className="bad" role="alert">{tell(failure)} <button type="button" className="text-link" onClick={() => { setFailure(null); setAttempt(attempt + 1) }}>{say("Coba lagi", "Try again")}</button></p>}
      <details open={failure !== null}>
        <summary>{say("Kirim ke grup atau channel, atau isi ID chat sendiri", "Send to a group or channel, or enter a chat ID")}</summary>
        <p>{say("Masukkan bot ke grup atau channel itu dulu, lalu isi ID-nya. Channel publik bisa memakai @nama.", "Add the bot to that group or channel first, then enter its ID. Public channels can use @name.")}</p>
        <form className="telegram-input" onSubmit={submit}>
          <input type="text" autoComplete="off" spellCheck={false} aria-label={say("ID chat", "Chat ID")} placeholder="-1001234567890" value={chatId} onChange={(event) => setChatId(event.target.value)} />
          <button type="submit" className="button" disabled={isChecking || chatId.trim() === ""}>{say("Pakai", "Use")}</button>
        </form>
      </details>
    </>
  )
}

const Setup = () => {
  const [text, setText] = useState("")
  const [bot, setBot] = useState<TelegramBot | null>(null)
  const [failure, setFailure] = useState<Words | null>(null)
  const [isChecking, setIsChecking] = useState(false)
  const token = findToken(text)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (token === null) return
    setIsChecking(true)
    setFailure(null)
    const found = await checkBot(token)
    setIsChecking(false)
    if ("token" in found) setBot(found)
    else setFailure(found)
  }

  return (
    <div className="sheet-body telegram-form">
      <p className="telegram-lead">{say("Alert beli dan jual masuk ke Telegram-mu lewat bot milikmu sendiri. Gratis, sekitar dua menit.", "Buy and sell alerts reach your Telegram through your own bot. It's free and takes about two minutes.")}</p>
      <Preview />
      <ol className="steps">
        <Step number={1} state={bot === null ? "current" : "done"} title={say("Buat bot", "Create a bot")}>
          {bot === null
            ? <>
                <p>{say("Buka @BotFather, kirim /newbot, lalu ikuti petunjuknya. Kamu akan mendapat token. Sudah punya bot? Lewati langkah ini.", "Open @BotFather, send /newbot, and follow the prompts. You'll get a token. Already have a bot? Skip this step.")}</p>
                <a className="button" href="https://t.me/BotFather" target="_blank" rel="noreferrer"><Icon name="external" />{say("Buka BotFather", "Open BotFather")}</a>
              </>
            : null}
        </Step>
        <Step number={2} state={bot === null ? "current" : "done"} title={say("Tempel token", "Paste the token")}>
          {bot === null
            ? <>
                <form className="telegram-input" onSubmit={submit}>
                  <input type="password" autoComplete="off" spellCheck={false} aria-label={say("Token bot", "Bot token")} placeholder="123456789:AAE…" value={text} onChange={(event) => { setText(event.target.value); setFailure(null) }} />
                  <button type="submit" className="button primary" disabled={token === null || isChecking}>{isChecking ? say("Mengecek…", "Checking…") : say("Lanjut", "Next")}</button>
                </form>
                {failure !== null
                  ? <p className="bad" role="alert">{tell(failure)}</p>
                  : text.trim() !== "" && token === null
                  ? <p className="warn">{say("Belum terlihat seperti token. Bentuknya angka, titik dua, lalu huruf acak.", "That doesn't look like a token yet. It's numbers, a colon, then random letters.")}</p>
                  : null}
              </>
            : <p>@{bot.username} <button type="button" className="text-link" onClick={() => { setBot(null); setText("") }}>{say("Ganti", "Change")}</button></p>}
        </Step>
        <Step number={3} state={bot === null ? "waiting" : "current"} title={say("Sambungkan chat", "Connect your chat")}>
          {bot === null ? <p>{say("Tekan Start di bot-mu, dan Tideonix langsung mengirim pesan tes.", "Press Start in your bot, and Tideonix sends a test message right away.")}</p> : <ChatStep bot={bot} />}
        </Step>
      </ol>
      <p className="muted">{say("Token hanya disimpan di browser ini dan dikirim langsung ke Telegram, tidak lewat server Tideonix.", "The token is stored only in this browser and sent straight to Telegram, never through Tideonix's server.")}</p>
    </div>
  )
}

const Connected = ({ link }: { link: TelegramLink }) => {
  const { isShared, rules } = useAlerts()
  const [isSending, setIsSending] = useState(false)
  const active = rules.filter(({ isOn }) => isOn).length
  const test = async () => {
    setIsSending(true)
    await sendTest()
    setIsSending(false)
  }
  return (
    <>
      <div className="sheet-body telegram-form">
        <Switch isOn={link.isOn} onChange={setTelegramOn}><b>{say("Kirim alert ke Telegram", "Send alerts to Telegram")}</b></Switch>
        <dl className="telegram-facts">
          <div><dt>Bot</dt><dd><a href={`https://t.me/${link.bot.username}`} target="_blank" rel="noreferrer">@{link.bot.username}</a></dd></div>
          <div><dt>{say("Dikirim ke", "Sends to")}</dt><dd>{link.chat.name}</dd></div>
          <div><dt>{say("Token yang dipantau", "Watched tokens")}</dt><dd>{active}</dd></div>
          <div>
            <dt>{say("Pesan terakhir", "Last message")}</dt>
            <dd role="status">
              {isSending
                ? say("Mengirim…", "Sending…")
                : link.last === null
                ? say("Belum ada", "None yet")
                : <span className={link.last.failure === null ? "good" : "bad"}>{link.last.failure === null ? say("Terkirim", "Delivered") : say("Gagal", "Failed")}, <Elapsed since={link.last.at} /> {say("lalu", "ago")}</span>}
            </dd>
          </div>
        </dl>
        {isSending || !link.last?.failure ? null : <p className="bad" role="alert">{tell(link.last.failure)}</p>}
        {active === 0 ? <p className="warn">{say("Belum ada token yang dipantau, jadi belum ada alert yang dikirim. Buka sebuah token, pilih Trade, lalu tekan Pasang alert.", "No tokens are being watched, so no alerts will be sent. Open a token, go to Trades, then press Set alert.")}</p> : null}
        <Preview />
        <h3>{say("Yang perlu diketahui", "Good to know")}</h3>
        <ul className="telegram-notes">
          <li>{say("Tideonix harus tetap terbuka di satu tab. Kalau semua tab ditutup atau komputer tidur, alert berhenti.", "Keep Tideonix open in a tab. Alerts stop if you close every tab or your computer sleeps.")}</li>
          <li>{say("Browser HP biasanya menghentikan tab di latar belakang, jadi buka Tideonix di komputer dan terima alert-nya di HP.", "Phone browsers usually pause background tabs, so open Tideonix on a computer and get the alerts on your phone.")}</li>
          <li>{say("Token bot hanya disimpan di browser ini. Memutus sambungan akan menghapusnya.", "The bot token is stored only in this browser. Disconnecting deletes it.")}</li>
          {isShared ? <li>{say("Bot di server Tideonix ini juga bisa mengirim alert yang sama. Pakai salah satu supaya pesannya tidak ganda.", "The bot on this Tideonix server can send the same alerts. Use only one of them to avoid duplicates.")}</li> : null}
        </ul>
      </div>
      <footer>
        <button type="button" className="button bad" onClick={disconnectTelegram}>{say("Putuskan", "Disconnect")}</button>
        <button type="button" className="button primary" disabled={isSending} onClick={test}>{say("Kirim pesan tes", "Send test message")}</button>
      </footer>
    </>
  )
}

export const TelegramForm = () => {
  const link = useTelegram()
  return link === null ? <Setup /> : <Connected link={link} />
}
