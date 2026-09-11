import type { ReactNode } from 'react'

export function Label({ children }: { children: ReactNode }) {
  return <label className="label">{children}</label>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <Label>{label}</Label>
      {children}
    </div>
  )
}

/** Tiny favicon-style glyph per menu item, kept in nav. */
export const ICONS: Record<string, string> = {
  Overview: '⬡',
  calendar: '▦',
  operations: '⚙',
  materials: '▣',
  collaboration: '◈',
  reference: '☰',
  reports: '▤',
}