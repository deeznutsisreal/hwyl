import { useEffect } from 'react'

const EVENT = 'hwyl:data-changed'

/** Tell the rest of the app (top bar, character status) that records changed. */
export function emitDataChanged() {
  window.dispatchEvent(new Event(EVENT))
}

export function useDataChanged(callback: () => void) {
  useEffect(() => {
    window.addEventListener(EVENT, callback)
    return () => window.removeEventListener(EVENT, callback)
  }, [callback])
}
