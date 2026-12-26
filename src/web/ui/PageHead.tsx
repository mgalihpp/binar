import type { ReactNode } from "react"
import { AlertsButton } from "./AlertsSheet.tsx"
import icon from "./icon.svg"
import { LanguageSwitch } from "./language.tsx"

interface PageHeadProps {
  readonly title: string
  readonly children?: ReactNode
}

export const PageHead = ({ children, title }: PageHeadProps) => (
  <header className="page-head">
    <div className="page-title"><h1>{title}</h1><AlertsButton /><LanguageSwitch /><img src={icon} alt="" /></div>
    {children === undefined ? null : <p className="muted">{children}</p>}
  </header>
)
