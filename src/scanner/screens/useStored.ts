import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

/**
 * Reads something from storage for a screen, and once more when changes that are still being
 * `saved` are done. It is also read again when `version` changes. The second result reads it again, and is done once that is on the screen.
 */
export function useStored<T>(read: () => Promise<T>, saved: Promise<unknown> | undefined, version: number, onProblem: (error: unknown) => void) {
  const [data, setData] = useState<T>()
  const turn = useRef(0) // Goes up with every reading, so that an older one never replaces a newer one.

  async function reload() {
    const mine = (turn.current += 1)
    try {
      const found = await read()
      if (turn.current === mine) flushSync(() => setData(found))
    } catch (error) {
      if (turn.current === mine) onProblem(error)
    }
  }

  const seen = useRef(version)
  useEffect(() => {
    if (seen.current === version) return
    seen.current = version
    void reload()
  }, [version])

  useEffect(() => {
    let gone = false
    void reload()
    void saved?.then(() => {
      if (!gone) void reload()
    })
    return () => {
      gone = true
      turn.current += 1
    }
  }, [])

  return [data, reload] as const
}
