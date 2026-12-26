import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react"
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
export const Menu = <K extends string>({ children, className, hint, label, onChoose, options, selected }: MenuProps<K>) => {
  const [isOpen, setIsOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const isMultiple = Array.isArray(selected)
  const isSelected = (key: K) => (isMultiple ? selected.includes(key) : key === selected)
  const hasChoice = options.length > 1

  useEffect(() => {
    if (!isOpen) return
    list.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true })
    list.current?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" })
    const closeOutside = ({ target }: PointerEvent) => {
      if (!box.current?.contains(target as Node)) setIsOpen(false)
    }
    document.addEventListener("pointerdown", closeOutside)
    return () => document.removeEventListener("pointerdown", closeOutside)
  }, [isOpen])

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
          <div ref={list} className="menu-list">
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

/** Pengganti `<select>` browser, supaya semua dropdown di Binar terlihat sama. */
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
