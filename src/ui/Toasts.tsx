import { useEffect, useState } from 'react'
import { getToasts, subscribeToasts } from '../notify'

export function Toasts() {
  const [, setTick] = useState(0)
  useEffect(() => subscribeToasts(() => setTick((t) => t + 1)), [])
  const toasts = getToasts()
  if (toasts.length === 0) return null
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          {t.message}
        </div>
      ))}
    </div>
  )
}