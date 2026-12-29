import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react"
import { prefersReducedMotion } from "./motion.ts"
import { Icon } from "./parts.tsx"

/** Satu baris pilihan di menu: centang menandai yang aktif. */
export const Choice = ({ children, isActive }: { children: ReactNode; isActive: boolean }) => (
  <>{children}{isActive ? <Icon name="check" /> : <span />}</>
)

interface SelectProps<K extends string> {
  readonly label: string
  readonly options: ReadonlyArray<{ readonly key: K; readonly name: string }>
  readonly selected: K
  readonly onChoose: (key: K) => void
}

interface MenuProps<K extends string> {
  readonly autoPlace?: boolean
  /** Daftar di drawer selalu naik; ruang dihitung setelah panelnya membesar. */
  readonly place?: "up"
  readonly className: string
  /** Nama tombol untuk pembaca layar. */
  readonly label: string
  readonly options: ReadonlyArray<{ readonly key: K; readonly content: ReactNode; /** Tombol tambahan di ujung baris. */ readonly aside?: ReactNode }>
  /** Daftar berarti boleh memilih lebih dari satu, dan menunya tetap terbuka setelah memilih. */
  readonly selected: K | ReadonlyArray<K>
  readonly onChoose: (key: K) => void
  /** Petunjuk singkat di atas daftar. */
  readonly hint?: string
  /** Isi tombol, yaitu pilihan yang sedang aktif. */
  readonly children: ReactNode
}

/** Tombol yang membuka daftar pilihan tepat di bawahnya. */
export const Menu = <K extends string>({ autoPlace = false, children, className, hint, label, onChoose, options, place, selected }: MenuProps<K>) => {
  const [isOpen, setIsOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [opensUp, setOpensUp] = useState(place === "up")
  const places = autoPlace || place === "up"
  const isMultiple = Array.isArray(selected)
  const isSelected = (key: K) => (isMultiple ? selected.includes(key) : key === selected)
  const hasChoice = options.length > 1

  useLayoutEffect(() => {
    if (!isOpen || !places || trigger.current === null || list.current === null) return
    const anchor = trigger.current.getBoundingClientRect()
    const bounds = box.current?.closest(".sheet-body")?.getBoundingClientRect()
    const above = anchor.top - (bounds?.top ?? 0) - 16
    const below = (bounds?.bottom ?? innerHeight) - anchor.bottom - 8
    const up = place === "up" || (above > below && below < Math.min(420, innerHeight * .6, list.current.scrollHeight))
    setOpensUp(up)
    list.current.style.setProperty("--menu-space", `${Math.max(80, up ? above : below)}px`)
  }, [isOpen, place, places])

  useEffect(() => {
    if (!isOpen) return
    list.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true })
    if (!places) list.current?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" })
    const closeOutside = ({ target }: PointerEvent) => {
      if (!box.current?.contains(target as Node)) setIsOpen(false)
    }
    document.addEventListener("pointerdown", closeOutside)
    return () => document.removeEventListener("pointerdown", closeOutside)
  }, [isOpen, places])

  const close = () => {
    setIsOpen(false)
    trigger.current?.focus()
  }
  const move = (event: KeyboardEvent) => {
    if (!isOpen) return
    if (event.key === "Escape") {
      // Hanya menunya yang tertutup, bukan dialog tempatnya berada.
      event.preventDefault()
      return close()
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const buttons = [...list.current?.querySelectorAll<HTMLElement>("button") ?? []]
    buttons.at((buttons.indexOf(document.activeElement as HTMLElement) + step) % buttons.length)?.focus()
  }

  return (
    <div ref={box} className={`menu ${className}`} onKeyDown={move}>
      <button ref={trigger} type="button" className="menu-trigger" disabled={!hasChoice} aria-expanded={isOpen} aria-label={label} onClick={() => setIsOpen(!isOpen)}>
        {children}
        {hasChoice ? <Icon name="down" /> : null}
      </button>
      {isOpen
        ? (
          <div ref={list} className={`menu-list${places ? " auto-place" : ""}${opensUp ? " opens-up" : ""}`}>
            {hint === undefined ? null : <p className="menu-hint">{hint}</p>}
            {options.map(({ aside, content, key }) => (
              <div key={key} className="menu-row">
                <button type="button" aria-pressed={isSelected(key)} onClick={() => { onChoose(key); if (!isMultiple) close() }}>{content}</button>
                {aside}
              </div>
            ))}
          </div>
        )
        : null}
    </div>
  )
}

/** Pengganti `<select>` browser, supaya semua dropdown di Tideonix terlihat sama. */
export const Select = <K extends string>({ label, onChoose, options, selected }: SelectProps<K>) => (
  <Menu
    className="select"
    label={label}
    options={options.map(({ key, name }) => ({ key, content: <Choice isActive={key === selected}><span>{name}</span></Choice> }))}
    selected={selected}
    onChoose={onChoose}
  >
    <span>{options.find(({ key }) => key === selected)?.name}</span>
  </Menu>
)
