import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { safeGetItem, safeSetItem } from './utils/storage'

type Theme = 'light' | 'dark'
const Ctx = createContext<{ theme: Theme; toggle: () => void; setTheme: (t: Theme) => void }>({
  theme: 'light',
  toggle: () => {},
  setTheme: () => {},
})

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => (safeGetItem('serviceops:theme', 'light') as Theme) || 'light')
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    safeSetItem('serviceops:theme', theme)
  }, [theme])
  return (
    <Ctx.Provider
      value={{
        theme,
        toggle: () => setTheme((t) => (t === 'light' ? 'dark' : 'light')),
        setTheme,
      }}
    >
      {children}
    </Ctx.Provider>
  )
}

export const useTheme = () => useContext(Ctx)