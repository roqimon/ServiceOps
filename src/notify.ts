// Lightweight Notification & Clipboard Helper — Zero dependencies, instant startup
export function copyText(text: string, successMsg = 'Disalin ke clipboard'): void {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard
      .writeText(text)
      .then(() => notify(successMsg))
      .catch(() => fallbackCopyText(text, successMsg))
  } else {
    fallbackCopyText(text, successMsg)
  }
}

function fallbackCopyText(text: string, successMsg: string) {
  let textArea: HTMLTextAreaElement | null = null
  try {
    textArea = document.createElement('textarea')
    textArea.value = text
    // Hindari scroll otomatis ke bawah halaman di mobile
    textArea.style.top = '0'
    textArea.style.left = '0'
    textArea.style.position = 'fixed'
    textArea.style.width = '2em'
    textArea.style.height = '2em'
    textArea.style.padding = '0'
    textArea.style.border = 'none'
    textArea.style.outline = 'none'
    textArea.style.boxShadow = 'none'
    textArea.style.background = 'transparent'
    textArea.style.opacity = '0.01'
    textArea.style.zIndex = '-1'
    textArea.setAttribute('readonly', '')
    document.body.appendChild(textArea)

    textArea.focus()
    textArea.setSelectionRange(0, text.length)

    // Dukungan seleksi khusus iOS Safari
    if (typeof navigator !== 'undefined' && navigator.userAgent && /ipad|iphone|ipod/i.test(navigator.userAgent)) {
      const range = document.createRange()
      range.selectNodeContents(textArea)
      const sel = window.getSelection()
      if (sel) {
        sel.removeAllRanges()
        sel.addRange(range)
      }
      textArea.setSelectionRange(0, 999999)
    } else {
      textArea.select()
    }

    const successful = document.execCommand('copy')
    if (successful) {
      notify(successMsg)
    } else {
      notify('Gagal menyalin ke clipboard', 'err')
    }
  } catch {
    notify('Gagal menyalin ke clipboard', 'err')
  } finally {
    if (textArea && textArea.parentNode) {
      textArea.parentNode.removeChild(textArea)
    }
  }
}

export function copyTsv(headers: string[], rows: string[][], successMsg = 'Disalin ke clipboard (TSV)'): void {
  const text = [headers, ...rows].map((r) => r.join('\t')).join('\n')
  copyText(text, successMsg)
}

// ---------------------------------------------------------------- toast (module-level, shown in layout)

export type Toast = { id: number; message: string; tone: 'ok' | 'err'; actionLabel?: string; onAction?: () => void }
let toasts: Toast[] = []
let listeners = new Set<() => void>()
let activeToastTimer: ReturnType<typeof setTimeout> | null = null

export function notify(message: string, tone: 'ok' | 'err' = 'ok', action?: { label: string; onClick: () => void }) {
  if (activeToastTimer) {
    clearTimeout(activeToastTimer)
    activeToastTimer = null
  }
  const existing = toasts[0]
  const id = existing && existing.message === message && existing.tone === tone ? existing.id : Date.now() + Math.random()
  const item: Toast = { id, message, tone, actionLabel: action?.label, onAction: action?.onClick }
  // Maksimal hanya 1 toast tampil agar tidak spam; toast biasa bertahan 3 detik, toast aksi bertahan 12 detik.
  const life = action ? 12000 : 3000
  toasts = [item]
  listeners.forEach((l) => l())
  activeToastTimer = setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id)
    activeToastTimer = null
    listeners.forEach((l) => l())
  }, life)
}

/** Tutup satu toast (dipakai setelah tombol aksinya diklik). */
export function dismissToast(id: number): void {
  if (activeToastTimer) {
    clearTimeout(activeToastTimer)
    activeToastTimer = null
  }
  toasts = toasts.filter((t) => t.id !== id)
  listeners.forEach((l) => l())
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
