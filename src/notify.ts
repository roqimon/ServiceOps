// Lightweight Notification & Clipboard Helper — Zero dependencies, instant startup
export function copyText(text: string, successMsg = 'Disalin ke clipboard'): void {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard
      .writeText(text)
      .then(() => notify(successMsg))
      .catch(() => fallbackCopyText(text, successMsg))
  } else {
    fallbackCopyText(text, successMsg)
  }
}

function fallbackCopyText(text: string, successMsg: string) {
  try {
    const textArea = document.createElement('textarea')
    textArea.value = text
    textArea.style.position = 'fixed'
    textArea.style.left = '-999999px'
    textArea.style.top = '-999999px'
    document.body.appendChild(textArea)
    textArea.focus()
    textArea.select()
    const successful = document.execCommand('copy')
    document.body.removeChild(textArea)
    if (successful) {
      notify(successMsg)
    } else {
      notify('Gagal menyalin ke clipboard', 'err')
    }
  } catch {
    notify('Gagal menyalin ke clipboard', 'err')
  }
}

export function copyTsv(headers: string[], rows: string[][], successMsg = 'Disalin ke clipboard (TSV)'): void {
  const text = [headers, ...rows].map((r) => r.join('\t')).join('\n')
  copyText(text, successMsg)
}

// ---------------------------------------------------------------- toast (module-level, shown in layout)

export type Toast = { id: number; message: string; tone: 'ok' | 'err' }
let toasts: Toast[] = []
let listeners = new Set<() => void>()

export function notify(message: string, tone: 'ok' | 'err' = 'ok') {
  const id = Date.now() + Math.random()
  toasts = [...toasts, { id, message, tone }]
  listeners.forEach((l) => l())
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id)
    listeners.forEach((l) => l())
  }, 3200)
}

export function getToasts(): Toast[] {
  return toasts
}

export function subscribeToasts(cb: () => void): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}
