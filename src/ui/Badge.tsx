export type Tone = 'neutral' | 'blue' | 'green' | 'red' | 'amber' | 'gray' | 'slate' | 'fgc' | 'ps1' | 'ps2' | 'ps3'

const MAP: Record<string, string> = {
  planned: 'blue',
  'in-progress': 'amber',
  done: 'green',
  new: 'gray',
  assigned: 'blue',
  completed: 'green',
  low: 'neutral',
  medium: 'blue',
  high: 'amber',
  critical: 'red',
  open: 'amber',
  yes: 'green',
  no: 'red',
  unknown: 'slate',
}

export function toneFor(key: string): Tone {
  const t = MAP[String(key).toLowerCase()]
  return (t as Tone) ?? 'neutral'
}

/** Badge ala codex: dot (opsional) + label. tone default neutral (tanpa dot). */
export function Badge({ tone = 'neutral', dot = false, children }: { tone?: Tone; dot?: boolean; children: React.ReactNode }) {
  return (
    <span className={`badge ${tone}`}>
      {dot && <i className="dot" />}
      {children}
    </span>
  )
}