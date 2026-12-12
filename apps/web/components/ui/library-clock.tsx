'use client'

import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'

// Hydrate all relative labels against the same instant, even across a minute boundary.
// One timer keeps visible cards current while the workspace stays open.
const Clock = createContext<number | undefined>(undefined)

export function LibraryClock({ initialTime, children }: { initialTime: number; children: ReactNode }) {
  const [now, setNow] = useState(initialTime)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const timer = window.setInterval(tick, 60_000)
    window.addEventListener('focus', tick)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [])
  return <Clock.Provider value={now}>{children}</Clock.Provider>
}

export const useLibraryTime = () => useContext(Clock)
